"""Submit PDFs from memory and track printer-reported completion."""
import asyncio
from io import BytesIO

from pyipp import IPP
from pyipp.enums import IppOperation, IppTag
from pyipp.tags import ATTRIBUTE_TAG_MAP
from pypdf import PdfReader, PdfWriter

from ..security.encryption import encryption_manager
from ..security.page_range import parse_and_validate_page_range
from ..security.validator import calculate_sha256

# The pyipp serializer skips attributes it does not recognize.
ATTRIBUTE_TAG_MAP["print-color-mode"] = IppTag.KEYWORD
ATTRIBUTE_TAG_MAP["media"] = IppTag.KEYWORD


def prepare_document(job):
    document = encryption_manager.decrypt_document(job.job_id, job.key_id)
    if calculate_sha256(document) != job.document_hash:
        raise ValueError("Document integrity check failed.")
    if job.page_range == "all":
        return document
    reader = PdfReader(BytesIO(document))
    pages, _ = parse_and_validate_page_range(job.page_range, len(reader.pages))
    writer = PdfWriter()
    for page in pages:
        writer.add_page(reader.pages[page - 1])
    stream = BytesIO()
    writer.write(stream)
    return stream.getvalue()


def print_request(job):
    return {
        "operation-attributes-tag": {
            "requesting-user-name": "PrintShield",
            "job-name": job.job_id,
            "document-format": "application/pdf",
            "ipp-attribute-fidelity": True,
        },
        "job-attributes-tag": {
            "copies": job.copies,
            "media": "iso_a4_210x297mm",
            "orientation-requested": 4 if job.orientation == "landscape" else 3,
            "print-color-mode": "color" if job.color_mode == "color" else "monochrome",
            "sides": "two-sided-long-edge" if job.duplex == "double_sided" else "one-sided",
        },
    }


def request(uri, operation, message):
    async def execute():
        async with IPP(uri, verify_ssl=True, request_timeout=15) as printer:
            return await asyncio.wait_for(printer.execute(operation, message), timeout=20)
    return asyncio.run(execute())


def validate(uri, job):
    response = request(uri, IppOperation.VALIDATE_JOB, print_request(job))
    if response["status-code"] != 0:
        raise ValueError("The printer cannot honor these settings.")


def submit(uri, job, document):
    response = request(uri, IppOperation.PRINT_JOB, {**print_request(job), "data": document})
    return response["jobs"][0]["job-id"]


def job_state(job):
    response = request(job.ipp_printer_uri, IppOperation.GET_JOB_ATTRIBUTES, {
        "operation-attributes-tag": {
            "requesting-user-name": "PrintShield",
            "job-id": job.ipp_job_id,
            "requested-attributes": ["job-state", "job-state-reasons"],
        }
    })
    result = response["jobs"][0]
    if "job-completed-with-errors" in result.get("job-state-reasons", []):
        return 8
    return result["job-state"]
