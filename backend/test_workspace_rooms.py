import unittest
from datetime import datetime, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi import HTTPException, UploadFile
from pypdf import PdfWriter
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from starlette.requests import Request

from app.config import settings
from app.database import Base
from app.models import PrintJob
from app.routers import workspace


class PrintRoomTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        paths = patch.multiple(settings, STORAGE_DIR=root / "files", KEYS_DIR=root / "keys", PRINTER_URI="")
        paths.start()
        self.addCleanup(paths.stop)
        settings.init_storage()
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.request = Request({"type": "http", "client": ("room-test", 1)})
        writer = PdfWriter()
        writer.add_blank_page(width=400, height=600)
        out = BytesIO()
        writer.write(out)
        self.pdf = out.getvalue()

    def upload(self, names, room_id=None, request_id=None, owner="customer"):
        files = [UploadFile(file=BytesIO(self.pdf), filename=name) for name in names]
        return workspace.send_job(files, room_id, request_id, "all", 1, "portrait", "black_and_white",
                                  "single_sided", "workspace", None, owner, self.db)

    def jobs(self, actor="workspace", owner="customer"):
        rows = workspace.list_jobs(actor, None, owner, self.db)["jobs"]
        return sorted(rows, key=lambda job: job["position"])

    def test_claim_once_then_print_files_in_order(self):
        room = self.upload(["first.pdf", "second.pdf"], request_id="a" * 32)
        self.assertEqual(self.upload(["first.pdf", "second.pdf"], request_id="a" * 32)["id"], room["id"])
        first, second = self.jobs()
        self.assertEqual([first["code"], second["code"]], [room["code"], None])
        self.assertTrue(second["canPreview"])
        workspace.claim_job(room["code"], self.request, "kiosk", None, self.db, True)
        self.upload(["third.pdf"], room["roomId"])
        kiosk = self.jobs("kiosk", None)
        self.assertEqual([job["filename"] for job in kiosk], ["first.pdf", "second.pdf", "third.pdf"])
        self.assertTrue(all(job["received"] and not job["canPreview"] for job in kiosk))
        with self.assertRaises(HTTPException) as out_of_turn:
            workspace.print_job(second["id"], "kiosk", None, self.db)
        self.assertEqual(out_of_turn.exception.status_code, 409)

        for index, job in enumerate(kiosk):
            released = workspace.print_job(job["id"], "kiosk", None, self.db)
            self.assertEqual(released["status"], "DEMO_PRINTING")
            self.assertTrue(all(j["status"] == "WAITING" for j in self.jobs()[index + 1:]))
            # Simulate the end of the demo without making the test wait a minute.
            self.db.get(PrintJob, job["id"]).expires_at = datetime.utcnow() - timedelta(seconds=1)
            self.db.commit()
            workspace.refresh_workspace_jobs(self.db)
            completed = self.jobs()[index]
            self.assertTrue(completed["purged"] and completed["receiptId"])
        self.assertEqual(len({job["receiptId"] for job in self.jobs()}), 3)

    def test_failed_upload_and_abandoned_room(self):
        with self.assertRaises(HTTPException):
            self.upload(["valid.pdf", "invalid.txt"])
        self.assertEqual(self.jobs(), [])
        self.assertEqual(list(settings.STORAGE_DIR.iterdir()), [])
        room = self.upload(["one.pdf", "two.pdf"])
        with self.assertRaises(HTTPException) as denied:
            self.upload(["foreign.pdf"], room["id"], owner="other-customer")
        self.assertEqual(denied.exception.status_code, 404)
        self.db.get(PrintJob, room["id"]).expires_at = datetime.utcnow() - timedelta(seconds=1)
        self.db.commit()
        workspace.refresh_workspace_jobs(self.db)
        workspace.refresh_workspace_jobs(self.db)
        self.assertTrue(all(j["status"] == "EXPIRED" and j["purged"] for j in self.jobs()))


if __name__ == "__main__":
    unittest.main()
