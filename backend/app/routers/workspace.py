import hashlib
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile, Request, Response, Query
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from ..config import settings
from ..database import get_workspace_db
from ..models import DigitalReceipt, PrintJob, JobHandoff
from .accounts import current_account, throttle
from ..security.cleanup import cleanup_service
from ..security.encryption import encryption_manager
from ..security.page_range import parse_and_validate_page_range
from ..security.validator import calculate_sha256, sanitize_filename, validate_pdf_content
from ..services import printer, job_documents
from ..services.receipt_service import receipt_service

router = APIRouter(prefix="/api/workspace", tags=["Shared print workspace"])
log = logging.getLogger(__name__)


def room(x_print_workspace: str = Header(...)):
    if not re.fullmatch(r"[a-f0-9]{32}", x_print_workspace):
        raise HTTPException(400, "Invalid workspace link.")
    return hashlib.sha256(x_print_workspace.encode()).hexdigest()


def visible(db, workspace, user):
    roles = [JobHandoff.receiver == workspace]
    if user:
        roles.extend([JobHandoff.owner_account == user.id, JobHandoff.receiver_account == user.id])
    shared = db.query(JobHandoff.job_id).filter(or_(*roles))
    return db.query(PrintJob).filter(or_(PrintJob.workspace_hash == workspace, PrintJob.job_id.in_(shared)))


def preview_owner_hash(x_print_preview_key: str | None = Header(None, pattern=r"^[a-f0-9]{32}$")):
    return hashlib.sha256(x_print_preview_key.encode()).hexdigest() if x_print_preview_key else None


def owns_preview(job, ticket, workspace, user, preview_owner):
    if ticket and ticket.owner_account:
        return user is not None and ticket.owner_account == user.id
    return (job.workspace_hash == workspace and preview_owner is not None
            and job.preview_owner_hash == preview_owner)


MIN_ROOM_EXPIRY_MINUTES = 1
MAX_ROOM_EXPIRY_MINUTES = 24 * 60


def summary(job, ticket=None, receipt=None, workspace=None, user=None, preview_owner=None):
    now = datetime.utcnow()
    status = job.job_status
    if status == "PENDING" and (
        job.expires_at <= now or (job.room_expires_at is not None and job.room_expires_at <= now)
    ):
        status = "EXPIRED"
    elif status == "WAITING" and job.room_expires_at is not None and job.room_expires_at <= now:
        status = "EXPIRED"
    owner = owns_preview(job, ticket, workspace, user, preview_owner)
    return {
        "roomId": job.room_id or job.job_id, "position": job.room_position or 1,
        "ownRoom": bool(job.room_id and owner),
        "canPreview": status in ("PENDING", "WAITING") and job.cleanup_status == "PENDING" and owner,
        "code": ticket.pin if ticket and status == "PENDING" and (
            owner or (job.workspace_hash == workspace and
                      (not job.room_id or (not job.preview_owner_hash and not ticket.owner_account)))
        ) else None,
        "receiptId": receipt.receipt_id if receipt else None,
        "received": bool(ticket and (ticket.receiver == workspace or (user and ticket.receiver_account == user.id))),
        "printedHere": bool(ticket and (ticket.printer_actor == workspace or (user and ticket.printer_account == user.id))),
        "claimed": bool(ticket and ticket.claimed),
        "id": job.job_id, "filename": job.original_filename, "status": status,
        "pages": job.total_document_pages, "selected": job.selected_pages_count,
        "range": job.page_range, "copies": job.copies, "orientation": job.orientation,
        "duplex": job.duplex, "color": job.color_mode, "sheets": job.total_sheets,
        "expiresAt": job.expires_at.replace(tzinfo=timezone.utc) if job.expires_at else None,
        "roomExpiresAt": job.room_expires_at.replace(tzinfo=timezone.utc) if job.room_expires_at else None,
        "purged": job.cleanup_status == "COMPLETED",
    }


@router.get("/jobs")
def list_jobs(workspace=Depends(room), user=Depends(current_account), preview_owner=Depends(preview_owner_hash),
              db: Session = Depends(get_workspace_db)):
    jobs = visible(db, workspace, user).outerjoin(JobHandoff, JobHandoff.job_id == PrintJob.job_id).outerjoin(
        DigitalReceipt, DigitalReceipt.job_id == PrintJob.job_id).add_entity(JobHandoff).add_entity(DigitalReceipt)
    return {"jobs": [summary(job, ticket, receipt, workspace, user, preview_owner)
                     for job, ticket, receipt in jobs.order_by(PrintJob.upload_timestamp.desc())],
            "printerConfigured": bool(settings.PRINTER_URI)}


class ReleaseCode(BaseModel):
    code: str = Field(pattern=r"^[0-9]{6}$")


@router.post("/jobs/receive")
def receive(data: ReleaseCode, request: Request, workspace=Depends(room), user=Depends(current_account),
            db: Session = Depends(get_workspace_db)):
    return claim_job(data.code, request, workspace, user, db, allow_sender=False)


@router.post("/jobs/open-room")
def open_room(data: ReleaseCode, request: Request, workspace=Depends(room), user=Depends(current_account),
              db: Session = Depends(get_workspace_db)):
    # A customer and an operator can also use different views in the same browser.
    return claim_job(data.code, request, workspace, user, db, allow_sender=True)


def claim_job(code, request, workspace, user, db, allow_sender):
    throttle(("redeem", request.client.host), 20)
    now = datetime.utcnow()
    pending = db.query(PrintJob.job_id).filter(
        PrintJob.job_status == "PENDING",
        PrintJob.expires_at > now,
        or_(PrintJob.room_expires_at.is_(None), PrintJob.room_expires_at > now),
    )
    if not allow_sender:
        pending = pending.filter(PrintJob.workspace_hash != workspace)
    ticket = db.query(JobHandoff).filter(JobHandoff.pin == code, JobHandoff.job_id.in_(pending))
    match = ticket.with_entities(JobHandoff.job_id).first()
    if match:
        changed = ticket.filter(JobHandoff.job_id == match.job_id).update(
            {"pin": None, "claimed": now, "receiver": workspace, "receiver_account": user.id if user else None},
            synchronize_session=False)
        if changed:
            members = select(PrintJob.job_id).where(PrintJob.room_id == match.job_id)
            db.query(JobHandoff).filter(JobHandoff.job_id.in_(members)).update(
                {"claimed": now, "receiver": workspace, "receiver_account": user.id if user else None},
                synchronize_session=False)
            db.commit()
            return {"received": True, "jobId": match.job_id, "roomId": match.job_id}
        db.rollback()
    raise HTTPException(409, "Room code unavailable. Check the digits or ask the customer for a fresh code.")


def received_job(db, job_id, workspace, user):
    permitted = [JobHandoff.receiver == workspace]
    if user:
        permitted.append(JobHandoff.receiver_account == user.id)
    job = db.query(PrintJob).join(JobHandoff, JobHandoff.job_id == PrintJob.job_id).filter(
        PrintJob.job_id == job_id, or_(*permitted)).first()
    if not job:
        raise HTTPException(404, "Open the room with its code first.")
    return job


def check_preview(job):
    now = datetime.utcnow()
    if (job.job_status not in ("PENDING", "WAITING") or job.cleanup_status != "PENDING"
            or (job.expires_at is not None and job.expires_at <= now)
            or (job.room_expires_at is not None and job.room_expires_at <= now)):
        raise HTTPException(410, "The preview has closed because this file was released or expired.")


@router.get("/jobs/{job_id}/preview")
def preview_page(job_id: str, page: int = Query(1, ge=1), workspace=Depends(room), user=Depends(current_account),
                 preview_owner=Depends(preview_owner_hash), db: Session = Depends(get_workspace_db)):
    job = db.get(PrintJob, job_id)
    if not job or not owns_preview(job, db.get(JobHandoff, job_id), workspace, user, preview_owner):
        raise HTTPException(404, "Preview unavailable for this job.")
    check_preview(job)
    if page > job.total_document_pages:
        raise HTTPException(404, "Page outside this document.")
    try:
        pdf = encryption_manager.decrypt_document(job.job_id, job.key_id)
        image = job_documents.render_page(pdf, page)
    except FileNotFoundError:
        raise HTTPException(410, "This file is no longer available.")
    except Exception as exc:
        raise HTTPException(422, "This PDF page could not be previewed.") from exc
    db.refresh(job)
    check_preview(job)
    return Response(image, media_type="image/png", headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/jobs/{job_id}/receipt.pdf")
def download_receipt(job_id: str, workspace=Depends(room), user=Depends(current_account),
                     db: Session = Depends(get_workspace_db)):
    job = received_job(db, job_id, workspace, user)
    receipt = db.query(DigitalReceipt).filter_by(job_id=job.job_id).first()
    if not receipt:
        raise HTTPException(409, "A receipt is available once the printer accepts the job.")
    return Response(job_documents.render_receipt(receipt), media_type="application/pdf",
                    headers={"Cache-Control": "no-store",
                             "Content-Disposition": f'attachment; filename="{receipt.receipt_id}.pdf"'})


def prepare_upload(file, workspace, preview_owner, page_range, copies, orientation, color, duplex):
    document = file.file.read(settings.MAX_FILE_SIZE_BYTES + 1)
    filename = sanitize_filename(file.filename or "")
    try:
        validate_pdf_content(document, file.filename or "")
        pdf = PdfReader(BytesIO(document))
        if pdf.is_encrypted:
            raise ValueError("Choose a readable, password-free PDF with at least one page.")
        count = len(pdf.pages)
        if not count:
            raise ValueError("The PDF has no pages to print.")
        _, selected = parse_and_validate_page_range(page_range, count)
    except HTTPException as exc:
        raise HTTPException(exc.status_code, f"{filename}: {exc.detail}") from exc
    except ValueError as exc:
        raise HTTPException(400, f"{filename}: {exc}") from exc
    except Exception as exc:
        raise HTTPException(400, f"{filename}: Choose a readable, password-free PDF.") from exc

    job = PrintJob(
        job_id=f"PS-{uuid4().hex}", workspace_hash=workspace, customer_id="workspace",
        preview_owner_hash=preview_owner, key_id=f"KEY-{uuid4().hex}", release_pin="",
        original_filename=filename, document_hash=calculate_sha256(document), file_size=len(document),
        configured_at=datetime.utcnow(), total_document_pages=count, page_count=count,
        selected_pages_count=selected, page_range=page_range.strip().lower() or "all", copies=copies,
        orientation=orientation, color_mode=color, duplex=duplex, job_status="WAITING",
    )
    job.calculate_cost()
    job.rate_per_page = job.total_cost = 0
    return job, document


def new_room_ticket(db, job_id, owner_account):
    for _ in range(16):
        try:
            with db.begin_nested():
                ticket = JobHandoff(job_id=job_id, pin=f"{secrets.randbelow(1000000):06d}",
                                    owner_account=owner_account)
                db.add(ticket)
                db.flush()
            return ticket
        except IntegrityError:
            continue
    raise HTTPException(503, "Room codes are busy. Please try again.")


def lock_open_room(db, room_id, workspace, user, preview_owner):
    # Serialize an append with code redemption and other appends before reading the queue.
    db.query(JobHandoff).filter_by(job_id=room_id).update({JobHandoff.job_id: JobHandoff.job_id})
    head = db.get(PrintJob, room_id)
    ticket = db.get(JobHandoff, room_id)
    if not head or head.room_id != room_id or not ticket or not owns_preview(head, ticket, workspace, user, preview_owner):
        raise HTTPException(404, "Print room unavailable.")
    now = datetime.utcnow()
    members = db.query(PrintJob).filter_by(room_id=room_id)
    closed = members.filter(or_(
        PrintJob.job_status.in_(("EXPIRED", "UNCONFIRMED")),
        (PrintJob.job_status == "PENDING") & (PrintJob.expires_at <= now),
        PrintJob.room_expires_at.is_not(None) & (PrintJob.room_expires_at <= now),
    )).first()
    active = members.filter(PrintJob.job_status.in_(("WAITING", "PENDING", "SUBMITTING", "PRINTING", "DEMO_PRINTING"))).first()
    if closed or not active:
        raise HTTPException(409, "This room has closed. Choose New room to send more files.")
    last = members.order_by(PrintJob.room_position.desc()).first()
    return ticket, last.room_position + 1, head.room_expires_at


@router.post("/jobs", status_code=201)
def send_job(
    file: list[UploadFile] = File(...), room_id: str | None = Form(None, max_length=64),
    request_id: str | None = Form(None, pattern=r"^[a-f0-9]{32}$"),
    page_range: str = Form("all", max_length=128), copies: int = Form(1, ge=1, le=50),
    orientation: Literal["portrait", "landscape"] = Form("portrait"),
    color: Literal["black_and_white", "color"] = Form("black_and_white"),
    duplex: Literal["single_sided", "double_sided"] = Form("single_sided"),
    expiry_minutes: int | None = Form(None, ge=MIN_ROOM_EXPIRY_MINUTES, le=MAX_ROOM_EXPIRY_MINUTES),
    workspace=Depends(room), user=Depends(current_account), preview_owner=Depends(preview_owner_hash),
    db: Session = Depends(get_workspace_db),
):
    owner_account = user.id if user else None
    request_key = hashlib.sha256(f"{workspace}:{owner_account or preview_owner}:{request_id}".encode()).hexdigest() if request_id else None

    def upload_summary(job):
        return summary(job, db.get(JobHandoff, job.job_id), workspace=workspace, user=user, preview_owner=preview_owner)

    if request_key:
        existing = db.query(PrintJob).filter_by(upload_request=request_key).first()
        if existing:
            return upload_summary(existing)

    if not room_id and expiry_minutes is None:
        raise HTTPException(
            422,
            f"Choose a room expiry time between {MIN_ROOM_EXPIRY_MINUTES} and {MAX_ROOM_EXPIRY_MINUTES} minutes.",
        )

    jobs = []
    try:
        for upload in file:
            job, document = prepare_upload(upload, workspace, None if user else preview_owner,
                                           page_range, copies, orientation, color, duplex)
            jobs.append(job)
            job.encrypted_file_path, _ = encryption_manager.encrypt_document(document, job.job_id, job.key_id)
            del document

        first = jobs[0]
        first.upload_request = request_key
        if room_id:
            head_ticket, position, room_deadline = lock_open_room(db, room_id, workspace, user, preview_owner)
        else:
            room_id, position = first.job_id, 1
            room_deadline = datetime.utcnow() + timedelta(minutes=expiry_minutes)
            first.job_status = "PENDING"
            first.expires_at = room_deadline
            # Establish a write transaction before the PIN-allocation savepoint.
            first.room_id, first.room_position = room_id, position
            db.add(first)
            db.flush()
            head_ticket = new_room_ticket(db, first.job_id, owner_account)

        for index, job in enumerate(jobs, position):
            job.room_id, job.room_position, job.room_expires_at = room_id, index, room_deadline
            db.add(job)
            if job.job_id != room_id:
                if not head_ticket.owner_account:
                    job.preview_owner_hash = preview_owner
                db.add(JobHandoff(job_id=job.job_id, owner_account=head_ticket.owner_account, receiver=head_ticket.receiver,
                                  receiver_account=head_ticket.receiver_account, claimed=head_ticket.claimed))
        db.commit()
    except Exception as exc:
        db.rollback()
        for job in jobs:
            for path in (settings.STORAGE_DIR / f"{job.job_id}.enc", settings.KEYS_DIR / f"{job.key_id}.key"):
                cleanup_service.secure_wipe_file(path)
        if request_key and isinstance(exc, IntegrityError):
            existing = db.query(PrintJob).filter_by(upload_request=request_key).first()
            if existing:
                return upload_summary(existing)
        raise
    return upload_summary(first)


@router.post("/jobs/{job_id}/print")
def print_job(job_id: str, workspace=Depends(room), user=Depends(current_account), db: Session = Depends(get_workspace_db)):
    query = visible(db, workspace, user).filter(PrintJob.job_id == job_id)
    job = query.first()
    if not job:
        raise HTTPException(404, "Job not found in this workspace.")
    if job.room_id:
        received_job(db, job_id, workspace, user)
    if job.job_status == "WAITING":
        raise HTTPException(409, "This file is waiting for its turn in the room.")
    now = datetime.utcnow()
    if (job.expires_at <= now or (job.room_expires_at is not None and job.room_expires_at <= now)
            or job.cleanup_status == "COMPLETED"):
        raise HTTPException(410, "This file has expired.")
    if job.job_status != "PENDING":
        raise HTTPException(409, "This job has already been released.")
    uri = settings.PRINTER_URI
    if uri:
        if not uri.startswith(("ipp://", "ipps://")):
            raise HTTPException(503, "Check the station printer address before printing.")
        try:
            printer.validate(uri, job)
        except Exception as exc:
            raise HTTPException(503, "Check the printer connection and its support for these settings.") from exc

    # The conditional write grants the right to submit to exactly one request.
    claimed = query.filter(
        PrintJob.job_status == "PENDING",
        PrintJob.expires_at > now,
        or_(PrintJob.room_expires_at.is_(None), PrintJob.room_expires_at > now),
    ).update(
        {"job_status": "SUBMITTING", "ipp_printer_uri": uri}, synchronize_session=False
    )
    db.commit()
    if not claimed:
        raise HTTPException(409, "This job was released or expired while connecting to the printer.")
    try:
        document = printer.prepare_document(job)
    except Exception as exc:
        job.job_status = "PRINT_FAILED"
        cleanup_service.execute_server_cleanup(db, job, trigger_reason="DOCUMENT_ERROR")
        raise HTTPException(422, "The document could not be prepared for printing.") from exc
    if uri:
        try:
            job.ipp_job_id = printer.submit(uri, job, document)
        except Exception as exc:
            # The printer may have received the request even if its reply was lost.
            job.job_status = "UNCONFIRMED"
            cleanup_service.execute_server_cleanup(db, job, trigger_reason="PRINT_UNCONFIRMED")
            raise HTTPException(502, "Printer response lost. Check the printer before sending another copy.") from exc
    accepted = datetime.utcnow()
    job.job_status = "PRINTING" if uri else "DEMO_PRINTING"
    job.expires_at = accepted + timedelta(seconds=60)
    ticket = db.get(JobHandoff, job_id) or JobHandoff(job_id=job_id)
    ticket.pin = None
    ticket.submitted = accepted
    ticket.printer_actor = workspace
    ticket.printer_account = user.id if user else None
    db.add(ticket)
    db.commit()
    receipt = receipt_service.generate_receipt_for_job(db, job_id) if uri else None
    return summary(job, ticket, receipt, workspace, user)


@router.post("/jobs/{job_id}/receipt")
def print_receipt(job_id: str, workspace=Depends(room), user=Depends(current_account), db: Session = Depends(get_workspace_db)):
    job = visible(db, workspace, user).filter(PrintJob.job_id == job_id).first()
    if not job:
        raise HTTPException(404, "Job not found in this workspace.")
    if not job.ipp_job_id and not (job.job_status == "DEMO_COMPLETED" and job.cleanup_status == "COMPLETED"):
        raise HTTPException(409, "The receipt is available after the printer accepts the job.")
    try:
        receipt = receipt_service.generate_receipt_for_job(db, job_id)
    except IntegrityError:
        db.rollback()
        receipt = db.query(DigitalReceipt).filter_by(job_id=job_id).one()
    return {"receiptId": receipt.receipt_id}


def refresh_workspace_jobs(db, now=None):
    """Runs independently of open browser tabs, including after a server restart."""
    now = now or datetime.utcnow()
    jobs = db.query(PrintJob).filter(PrintJob.workspace_hash.is_not(None), or_(
        PrintJob.job_status == "PRINTING",
        or_(PrintJob.ipp_job_id.is_not(None), PrintJob.job_status == "DEMO_COMPLETED")
        & ~PrintJob.job_id.in_(db.query(DigitalReceipt.job_id)),
        (PrintJob.expires_at <= now) & (PrintJob.cleanup_status != "COMPLETED"),
        PrintJob.job_status.in_(("PENDING", "WAITING")) & PrintJob.room_expires_at.is_not(None) & (PrintJob.room_expires_at <= now),
        PrintJob.job_status.in_(["PRINTED", "PRINT_FAILED", "UNCONFIRMED"]) & (PrintJob.cleanup_status != "COMPLETED"),
    )).all()
    for job in jobs:
        try:
            if job.job_status == "PRINTING":
                try:
                    state = printer.job_state(job)
                except Exception:
                    state = None
                if state == 9:
                    job.job_status = "PRINTED"
                elif state in (7, 8):
                    job.job_status = "PRINT_FAILED"
                elif state is None and now > job.expires_at + timedelta(minutes=10):
                    job.job_status = "UNCONFIRMED"
            elif job.job_status == "DEMO_PRINTING" and job.expires_at <= now:
                job.job_status = "DEMO_COMPLETED"
            elif job.job_status == "PENDING" and (
                job.expires_at <= now or (job.room_expires_at is not None and job.room_expires_at <= now)
            ):
                # A print request may have claimed this job since the sweep began.
                changed = db.query(PrintJob).filter_by(job_id=job.job_id, job_status="PENDING").update(
                    {"job_status": "EXPIRED"}, synchronize_session=False)
                db.commit()
                if not changed:
                    continue
            elif job.job_status == "WAITING" and job.room_expires_at is not None and job.room_expires_at <= now:
                changed = db.query(PrintJob).filter_by(job_id=job.job_id, job_status="WAITING").update(
                    {"job_status": "EXPIRED", "expires_at": now}, synchronize_session=False)
                db.commit()
                if not changed:
                    continue
                db.refresh(job)
            elif job.job_status == "SUBMITTING":
                # Allow an in-flight printer request to finish before crash recovery.
                if now < job.expires_at + timedelta(minutes=1):
                    continue
                job.job_status = "UNCONFIRMED"
            if job.cleanup_status != "COMPLETED" and (
                job.job_status in ("EXPIRED", "PRINT_FAILED", "UNCONFIRMED")
                or (job.expires_at is not None and job.expires_at <= now)
            ):
                ticket = db.get(JobHandoff, job.job_id)
                if ticket:
                    ticket.pin = None
                cleanup_service.execute_server_cleanup(db, job, trigger_reason=job.job_status)
            else:
                db.commit()
            if job.ipp_job_id or (job.job_status == "DEMO_COMPLETED" and job.cleanup_status == "COMPLETED"):
                receipt_service.generate_receipt_for_job(db, job.job_id)
        except Exception:
            db.rollback()
            log.exception("Could not update print job %s", job.job_id)

    waiting = db.query(PrintJob).filter_by(job_status="WAITING")
    if waiting.first() is None:
        return
    # Stop the whole room if it was abandoned, its deadline elapsed, or the printer lost track of a file.
    sibling = aliased(PrintJob)
    same_room = select(sibling.job_id).where(sibling.room_id == PrintJob.room_id).correlate(PrintJob)
    waiting.filter(or_(
        same_room.where(sibling.job_status.in_(("EXPIRED", "UNCONFIRMED"))).exists(),
        PrintJob.room_expires_at.is_not(None) & (PrintJob.room_expires_at <= now),
    )).update({"job_status": "EXPIRED", "expires_at": now}, synchronize_session=False)
    # Only the immediate successor receives the remaining room window (or default fallback for legacy jobs).
    previous_finished = same_room.where(sibling.room_position == PrintJob.room_position - 1,
                                        sibling.job_status.in_(("PRINTED", "DEMO_COMPLETED", "PRINT_FAILED")))
    default_deadline = now + timedelta(minutes=settings.JOB_EXPIRATION_DEFAULT_MINUTES)
    waiting.filter(previous_finished.exists()).update(
        {
            "job_status": "PENDING",
            "expires_at": func.coalesce(PrintJob.room_expires_at, default_deadline),
        },
        synchronize_session=False)
    db.commit()
