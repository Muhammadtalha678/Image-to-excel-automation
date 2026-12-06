import io
import json
import os
import re
import shutil
import time
import uuid
from statistics import median
from typing import List
from urllib.parse import quote

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from PIL import Image, ImageOps
from pydantic import BaseModel
import pytesseract

# Windows par Tesseract aksar is jagah install hota hai
WINDOWS_TESSERACT = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
if os.path.isfile(WINDOWS_TESSERACT):
    pytesseract.pytesseract.tesseract_cmd = WINDOWS_TESSERACT

# Urdu bhi chahiye to Tesseract mein Urdu data install karke "eng+urd" likhein
OCR_LANG = os.getenv("OCR_LANG", "eng")

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Relative path: folder ke naam mein ajeeb character ho to bhi chalta hai.
# Server hamesha backend folder ke andar se chalayein.
UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


def safe_name(label: str) -> str:
    name = "".join(c if c.isalnum() or c in ("_", "-") else "_" for c in label.strip())
    if not name:
        raise HTTPException(400, "Student ID khali nahi ho sakti.")
    return name


def prepare_image(source, target_path: str) -> None:
    """Mobile photo ko seedha (rotate) karke saaf JPG mein save karta hai."""
    img = Image.open(source)
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((2400, 2400))
    img.save(target_path, "JPEG", quality=90)


def group_visual_rows(words):
    """Aik hi line par nazar aane wale words ko ikatha karta hai."""
    rows = []
    for word in sorted(words, key=lambda w: w["y"] + w["h"] / 2):
        center = word["y"] + word["h"] / 2
        if rows and abs(center - rows[-1]["center"]) < max(word["h"], rows[-1]["h"]) * 0.6:
            rows[-1]["words"].append(word)
        else:
            rows.append({"center": center, "h": word["h"], "words": [word]})
    return [sorted(r["words"], key=lambda w: w["x"]) for r in rows]


def layout_text(words) -> str:
    """Tasveer jaisi spacing ke saath text banata hai."""
    if not words:
        return ""
    char_width = max(median(w["w"] / max(len(w["text"]), 1) for w in words), 0.002)
    left = min(w["x"] for w in words)
    lines = []
    previous_bottom = None
    for row in group_visual_rows(words):
        top = min(w["y"] for w in row)
        height = median(w["h"] for w in row)
        if previous_bottom is not None and top - previous_bottom > height * 1.5:
            lines.append("")
        line = ""
        for w in row:
            column = int((w["x"] - left) / char_width)
            gap = max(column - len(line), 1 if line else 0)
            line += " " * gap + w["text"]
        lines.append(line)
        previous_bottom = max(w["y"] + w["h"] for w in row)
    return "\n".join(lines)


def run_ocr(image_path: str):
    """Text ke saath har word ki jagah (0 se 1 ke darmiyan) bhi nikalta hai."""
    img = Image.open(image_path)
    gray = ImageOps.autocontrast(ImageOps.grayscale(img), cutoff=1)
    if gray.width < 1800:
        ratio = 1800 / gray.width
        gray = gray.resize((1800, int(gray.height * ratio)))

    data = pytesseract.image_to_data(gray, lang=OCR_LANG, output_type=pytesseract.Output.DICT)

    words = []
    for i, raw in enumerate(data["text"]):
        text = raw.strip()
        confidence = float(data["conf"][i])
        if not text or confidence < 0:
            continue
        words.append({
            "text": text,
            "x": round(data["left"][i] / gray.width, 5),
            "y": round(data["top"][i] / gray.height, 5),
            "w": round(data["width"][i] / gray.width, 5),
            "h": round(data["height"][i] / gray.height, 5),
            "conf": round(confidence),
        })
    return words


def build_page(number: int, image_path: str, url: str):
    try:
        words = run_ocr(image_path)
        text = layout_text(words)
        error = None
    except Exception as e:  # OCR fail ho tab bhi tasveer save rahegi
        words, text, error = [], "", str(e)
    return {
        "page_number": number,
        "image_path": url,
        "ocr_text": text,
        "words": words,
        "ocr_error": error,
    }


def save_student_json(folder: str, data: dict) -> None:
    with open(os.path.join(folder, "data.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


# 1. Mobile se Images Upload & OCR
@app.post("/upload-student")
def upload_student(
    student_label: str = Form(...),
    files: List[UploadFile] = File(...),
    overwrite: bool = Form(False),
):
    name = safe_name(student_label)
    final_folder = os.path.join(UPLOAD_DIR, name)

    if os.path.isfile(os.path.join(final_folder, "data.json")) and not overwrite:
        raise HTTPException(409, f"{name} pehle se mojood hai.")

    # Pehle temporary folder mein kaam, taake fail hone par purana data zaya na ho
    temp_folder = os.path.join(UPLOAD_DIR, f".tmp_{uuid.uuid4().hex}")
    os.makedirs(temp_folder)
    version = int(time.time())
    try:
        pages = []
        for number, file in enumerate(files, start=1):
            filename = f"page_{number}.jpg"
            path = os.path.join(temp_folder, filename)
            try:
                prepare_image(file.file, path)
            except Exception:
                raise HTTPException(400, f"Page {number} ki tasveer khul nahi saki. JPG ya PNG use karein.")
            pages.append(build_page(number, path, f"/uploads/{name}/{filename}?v={version}"))

        student = {"student_id": name, "total_pages": len(pages), "pages": pages}
        save_student_json(temp_folder, student)

        if os.path.isdir(final_folder):
            shutil.rmtree(final_folder)
        os.replace(temp_folder, final_folder)
    finally:
        if os.path.isdir(temp_folder):
            shutil.rmtree(temp_folder)

    failed = sum(1 for p in pages if p["ocr_error"])
    message = f"{name} save ho gaya ({len(pages)} pages)."
    if failed:
        message += f" Lekin {failed} page par OCR nahi chala: {next(p['ocr_error'] for p in pages if p['ocr_error'])}"
    return {"status": "success", "message": message, "data": student}


def natural_key(text: str):
    return [int(t) if t.isdecimal() else t.lower() for t in re.split(r"(\d+)", text)]


# 2. Tamam Students Fetch Karein
@app.get("/students")
def get_students():
    students = []
    for folder in sorted(os.listdir(UPLOAD_DIR), key=natural_key):
        json_path = os.path.join(UPLOAD_DIR, folder, "data.json")
        if not folder.startswith(".") and os.path.isfile(json_path):
            with open(json_path, "r", encoding="utf-8") as f:
                students.append(json.load(f))
    return {"students": students}


# 3. Purane uploads par dobara OCR
@app.post("/students/{student_id}/reocr")
def reocr_student(student_id: str):
    name = safe_name(student_id)
    folder = os.path.join(UPLOAD_DIR, name)
    json_path = os.path.join(folder, "data.json")
    if not os.path.isfile(json_path):
        raise HTTPException(404, "Student nahi mila.")

    with open(json_path, "r", encoding="utf-8") as f:
        student = json.load(f)

    version = int(time.time())
    pages = []
    for page in student["pages"]:
        filename = os.path.basename(page["image_path"].split("?")[0])
        path = os.path.join(folder, filename)
        if not os.path.isfile(path):
            pages.append(page)
            continue
        # Purani tasveer ko bhi seedha kar dein
        original = Image.open(path)
        if original.getexif().get(274, 1) != 1:
            fixed = ImageOps.exif_transpose(original).convert("RGB")
            original.close()
            fixed.save(path, quality=90)
        else:
            original.close()
        pages.append(build_page(page["page_number"], path, f"/uploads/{name}/{filename}?v={version}"))

    student["pages"] = pages
    save_student_json(folder, student)
    return {"student": student}


# 4. Formatted Excel File Generate & Download Karein
class ExcelExportRequest(BaseModel):
    heading: str
    sub_heading: str
    columns: List[str]
    rows: List[List[str]]


def write_text(ws, row: int, column: int, value: str):
    cell = ws.cell(row=row, column=column, value=ILLEGAL_CHARACTERS_RE.sub("", str(value)))
    cell.data_type = "s"  # "=" se shuru hone wala OCR text formula na ban jaye
    return cell


@app.post("/export-excel")
def export_excel(payload: ExcelExportRequest):
    if not payload.columns:
        raise HTTPException(400, "Kam az kam aik column chahiye.")

    wb = Workbook()
    ws = wb.active
    ws.title = "Records"
    total_cols = len(payload.columns)
    current_row = 1

    side = Side(style="thin", color="94A3B8")
    border = Border(left=side, right=side, top=side, bottom=side)
    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")

    for value, font, height in (
        (payload.heading.strip(), Font(size=16, bold=True), 30),
        (payload.sub_heading.strip(), Font(size=12, italic=True), 24),
    ):
        if not value:
            continue
        cell = write_text(ws, current_row, 1, value)
        cell.font = font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        if total_cols > 1:
            ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=total_cols)
        ws.row_dimensions[current_row].height = height
        current_row += 1

    if current_row > 1:
        current_row += 1

    header_row = current_row
    for col, name in enumerate(payload.columns, start=1):
        cell = write_text(ws, current_row, col, name)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.fill = header_fill
        cell.border = border
    ws.row_dimensions[current_row].height = 22
    current_row += 1

    for row in payload.rows:
        if all(not str(v).strip() for v in row):
            continue
        for col in range(1, total_cols + 1):
            cell = write_text(ws, current_row, col, row[col - 1] if col <= len(row) else "")
            cell.border = border
            cell.alignment = Alignment(vertical="center", wrap_text=True)
        current_row += 1

    for col in range(1, total_cols + 1):
        longest = max(len(str(ws.cell(row=r, column=col).value or "")) for r in range(header_row, current_row))
        ws.column_dimensions[get_column_letter(col)].width = max(min(longest + 4, 45), 14)

    ws.freeze_panes = ws.cell(row=header_row + 1, column=1)

    stream = io.BytesIO()
    wb.save(stream)
    stream.seek(0)

    filename = re.sub(r'[\\/:*?"<>|\r\n]+', "_", payload.heading.strip()) or "Student_Records"
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=\"records.xlsx\"; filename*=UTF-8''{quote(filename)}.xlsx"},
    )