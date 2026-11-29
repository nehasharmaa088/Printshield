from contextlib import asynccontextmanager
from threading import Event, Thread
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from .config import settings
from .database import engine, Base, get_db, ensure_schema_migrations
from .models import PrintJob
from .routers import jobs, station, cleanup, receipts, workspace, accounts
from .security.encryption import encryption_manager
from .security.validator import calculate_sha256

# Initialize SQLite database schema and migrate missing columns
Base.metadata.create_all(bind=engine)
ensure_schema_migrations(engine)

def cleanup_stuck_jobs():
    """
    On startup: auto-cleanup any jobs stuck in PRINTING or AUTHORIZED state
    with PENDING cleanup (e.g. from a previous server crash or missed PRINT_SUCCESS signal).
    """
    import logging
    from .database import SessionLocal
    from .models import PrintJob
    from .security.cleanup import cleanup_service as _cleanup
    log = logging.getLogger("printshield.startup")
    db = SessionLocal()
    try:
        stuck_jobs = db.query(PrintJob).filter(
            PrintJob.workspace_hash.is_(None),
            PrintJob.cleanup_status == "PENDING",
            PrintJob.job_status.in_(["PRINTING", "COMPLETED"])
        ).all()
        for job in stuck_jobs:
            log.warning(f"[STARTUP CLEANUP] Found stuck job {job.job_id} in status {job.job_status}. Running cleanup.")
            try:
                _cleanup.execute_server_cleanup(db, job, trigger_reason="STARTUP_RECOVERY")
            except Exception as e:
                log.error(f"[STARTUP CLEANUP] Failed for {job.job_id}: {e}")
    finally:
        db.close()

def start_retention_sweep_daemon(stop):
    """
    Background auto-purge daemon:
    Periodically checks for print jobs that have reached their 1-minute expiration TTL.
    Automatically purges their encrypted files, wrapped keys, and access tokens from disk.
    """
    import logging
    from .database import SessionLocal
    from .security.cleanup import cleanup_service as _cleanup

    log = logging.getLogger("printshield.daemon")

    def _daemon_loop():
        while not stop.is_set():
            try:
                db = SessionLocal()
                try:
                    workspace.refresh_workspace_jobs(db)
                    purged_reports = _cleanup.sweep_expired_jobs(db)
                    if purged_reports:
                        log.info(f"[RETENTION DAEMON] Auto-purged {len(purged_reports)} expired jobs (1-minute TTL reached).")
                finally:
                    db.close()
            except Exception as e:
                log.error(f"[RETENTION DAEMON] Error during sweep: {e}")
            stop.wait(1)

    thread = Thread(target=_daemon_loop, daemon=True, name="PrintShieldRetentionDaemon")
    thread.start()
    return thread


@asynccontextmanager
async def lifespan(app):
    cleanup_stuck_jobs()
    stop = Event()
    worker = start_retention_sweep_daemon(stop)
    try:
        yield
    finally:
        stop.set()
        worker.join(timeout=2)

app = FastAPI(
    lifespan=lifespan,
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="Privacy-First Cybercafé Printing API with AES-256-GCM Zero-Retention Storage",
    docs_url="/docs",
    redoc_url="/redoc"
)

# CORS configuration: local Vite dev origins plus deployed frontends via CORS_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        *(origin.strip() for origin in settings.CORS_ORIGINS.split(",") if origin.strip()),
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include Routers
app.include_router(accounts.router)
app.include_router(workspace.router)
app.include_router(jobs.router)
app.include_router(station.router)
app.include_router(cleanup.router)
app.include_router(receipts.router)

@app.get("/")
def root():
    return {
        "service": "PrintShield Backend API",
        "status": "online",
        "encryption": "AES-256-GCM Authenticated",
        "docs": "/docs"
    }

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "database": "sqlite_connected",
        "storage": "isolated_private_vault",
        "master_key": "configured"
    }

@app.get("/api/jobs/{job_id}/verify-decryption")
def verify_job_decryption(job_id: str, db: Session = Depends(get_db)):
    """
    Cryptographic Integrity Verification Test Endpoint:
    Decrypts the stored AES-256-GCM ciphertext in memory and verifies that
    the decrypted file's SHA-256 hash matches the recorded document_hash bit-for-bit.
    Never writes plaintext to disk.
    """
    job = db.query(PrintJob).filter(PrintJob.job_id == job_id).first()
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job {job_id} not found."
        )

    try:
        decrypted_bytes = encryption_manager.decrypt_document(job.job_id, job.key_id)
        decrypted_hash = calculate_sha256(decrypted_bytes)
        
        matches = (decrypted_hash == job.document_hash)
        
        return {
            "job_id": job.job_id,
            "filename": job.original_filename,
            "recorded_sha256": job.document_hash,
            "decrypted_sha256": decrypted_hash,
            "integrity_verified": matches,
            "decrypted_size_bytes": len(decrypted_bytes),
            "is_valid_pdf_magic": decrypted_bytes.startswith(b"%PDF-"),
            "status": "PASSED" if matches else "FAILED"
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Decryption verification failed: {str(e)}"
        )

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host=settings.API_HOST, port=settings.API_PORT, reload=True)
