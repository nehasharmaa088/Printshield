"""In-memory page previews and printable snapshots of a signed receipt."""
import json
from contextlib import closing
from io import BytesIO
from threading import Lock
from xml.sax.saxutils import escape

import pypdfium2 as pdfium
from pypdf import PdfReader, PdfWriter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

# PDFium is not thread safe, even when rendering different documents.
_pdfium_lock = Lock()


def render_page(document, number):
    with _pdfium_lock, closing(pdfium.PdfDocument(document)) as pdf, closing(pdf[number - 1]) as page:
        width, height = page.get_size()
        if min(width, height) <= 0:
            raise ValueError("Invalid page dimensions")
        with closing(page.render(scale=min(1.75, 1200 / max(width, height)))) as bitmap:
            output = BytesIO()
            with bitmap.to_pil() as image:
                image.save(output, format="PNG")
            return output.getvalue()


def render_receipt(receipt):
    data = json.loads(receipt.canonical_data)
    output = BytesIO()
    sheet = SimpleDocTemplate(output, pagesize=A4, title="PrintShield print receipt",
                              leftMargin=48, rightMargin=48, topMargin=44, bottomMargin=42)
    heading = ParagraphStyle("Heading", fontName="Helvetica-Bold", fontSize=27, leading=35, textColor="#182c47")
    label = ParagraphStyle("Label", fontName="Helvetica-Bold", fontSize=9, leading=13, textColor="#46647a")
    value = ParagraphStyle("Value", fontName="Helvetica", fontSize=10, leading=14, textColor="#21364c")

    def paragraph(text, style=value):
        return Paragraph(escape(str(text)), style)

    demo = receipt.print_submission_status == "DEMO_COMPLETED"
    fields = [
        ("Receipt code", receipt.receipt_id), ("Document", receipt.original_filename),
        ("Station", receipt.station_id), ("Demo started" if demo else "Printer accepted", data.get("submitted_at") or "Recorded"),
        ("Print status", receipt.print_submission_status.replace("_", " ")),
        ("Print settings", f"{receipt.total_pages} document pages / {receipt.copies} copies / {receipt.total_sheets} sheets"),
        ("File expiry", data.get("expires_at") or "See station record"),
        ("Server cleanup", receipt.server_cleanup_status), ("File removed", data.get("cleaned_at") or "Pending"),
        ("PrintShield total", "Free" if receipt.total_cost == 0 else f"{receipt.total_cost:.2f}"),
        ("Document SHA-256", receipt.document_hash), ("Receipt SHA-256", receipt.receipt_hash),
    ]
    rows = [[paragraph(key, label), paragraph(val)] for key, val in fields]
    table = Table(rows, colWidths=[112, sheet.width - 112], hAlign="LEFT")
    table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("LINEBELOW", (0, 0), (-1, -1), .4, colors.HexColor("#dce4ec")),
                               ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7)]))
    sheet.build([paragraph("PRINTSHIELD", label), paragraph("Demo print receipt" if demo else "Print receipt", heading),
                 Spacer(1, 16), table, Spacer(1, 20),
                 paragraph("To find this receipt later, enter the full receipt code in Printing history. Anyone with the code can view this receipt.")])
    writer = PdfWriter()
    writer.append(PdfReader(output))
    proof = {"canonical_data": receipt.canonical_data, "signature": receipt.signature,
             "public_key": receipt.signer_public_key}
    writer.add_attachment("signed-receipt.json", json.dumps(proof).encode())
    result = BytesIO()
    writer.write(result)
    return result.getvalue()

