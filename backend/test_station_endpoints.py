"""Legacy station redemption and print status reporting."""
import io
import sys
import base64
import hashlib
from pathlib import Path
from datetime import datetime
from fastapi import UploadFile, HTTPException
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import pypdf

# Add backend directory to sys.path
BASE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE_DIR))

from app.database import SessionLocal, Base, engine, ensure_schema_migrations
from app.models import PrintJob
from app.schemas import (
    ConfigurePrintJobRequest,
    GenerateQRRequest,
    RedeemTokenRequest,
    ReportPrintRequest
)
from app.routers.jobs import (
    upload_and_encrypt_document,
    configure_print_job,
    generate_one_time_qr
)
from app.routers.station import (
    redeem_one_time_token,
    report_print_status
)

def create_sample_pdf() -> bytes:
    writer = pypdf.PdfWriter()
    for _ in range(2):
        writer.add_blank_page(width=595, height=842)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()

def run_tests():
    print("=" * 70)
    print(" PRINTSHIELD STATION AGENT PROTOCOL TEST SUITE")
    print("=" * 70)

    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations(engine)

    db = SessionLocal()
    try:
        # Step 1: Upload and configure PDF
        print("\n[STEP 1] Uploading and configuring sample PDF...")
        pdf_bytes = create_sample_pdf()
        original_hash = hashlib.sha256(pdf_bytes).hexdigest()
        customer_id = "usr-cst-9021"

        upload_file = UploadFile(
            file=io.BytesIO(pdf_bytes),
            filename="classified_kiosk_doc.pdf",
            headers={"content-type": "application/pdf"}
        )
        upload_res = upload_and_encrypt_document(
            file=upload_file,
            customer_id=customer_id,
            color_mode="black_and_white",
            copies=1,
            db=db
        )
        job_id = upload_res.job_id

        # Configure to PENDING
        cfg = ConfigurePrintJobRequest(
            customer_id=customer_id,
            copies=1,
            page_range="all",
            paper_size="A4",
            orientation="portrait",
            color_mode="black_and_white",
            duplex="single_sided",
            expiration_minutes=30,
            station_id="TERM-CYBERHUB-04"
        )
        configure_print_job(job_id=job_id, payload=cfg, db=db)
        print(f" -> Job {job_id} created with SHA-256: {original_hash}")

        # Step 3: Generate token and redeem at station
        print("\n[STEP 3] Generating QR token and redeeming at kiosk station...")
        gen_req = GenerateQRRequest(
            customer_id=customer_id,
            expiry_seconds=300,
            station_id="TERM-CYBERHUB-04"
        )
        gen_res = generate_one_time_qr(job_id=job_id, payload=gen_req, db=db)
        print(f" -> Token generated: {gen_res.manual_code}")

        redeem_req = RedeemTokenRequest(
            station_id="TERM-CYBERHUB-04",
            token=gen_res.raw_token
        )
        redeem_res = redeem_one_time_token(payload=redeem_req, db=db)
        assert redeem_res.job_status == "AUTHORIZED"
        print(f" -> Token redeemed! Job status updated to: {redeem_res.job_status}")

        # Step 6: Report print submission status
        print("\n[STEP 6] Reporting print submission status to backend...")
        report_sub = ReportPrintRequest(
            station_id="TERM-CYBERHUB-04",
            status="PRINT_SUBMITTED",
            printer_name="Microsoft Print to PDF",
            details="Spool submitted to Microsoft Print to PDF"
        )
        rep_res1 = report_print_status(job_id=job_id, payload=report_sub, db=db)
        assert rep_res1.job_status == "PRINTING"
        print(f" -> Reported submission: status is now '{rep_res1.job_status}'")

        # Step 7: Report physical print completion
        print("\n[STEP 7] Reporting physical print completion to backend...")
        report_comp = ReportPrintRequest(
            station_id="TERM-CYBERHUB-04",
            status="PRINT_SUCCESS",
            printer_name="Microsoft Print to PDF",
            details="Physical output confirmed"
        )
        rep_res2 = report_print_status(job_id=job_id, payload=report_comp, db=db)
        assert rep_res2.job_status == "COMPLETED"
        print(f" -> Reported completion: status is now '{rep_res2.job_status}'")

        print("\n" + "=" * 70)
        print("ALL STATION AGENT PROTOCOL TESTS PASSED 100%!")
        print("=" * 70)

    finally:
        db.close()

if __name__ == "__main__":
    run_tests()
