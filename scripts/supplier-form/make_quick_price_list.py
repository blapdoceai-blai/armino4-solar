"""
ARMINO4 Quick Price List (.xlsx), 2026-12-15 (Billy): one simple sheet a supplier copies its prices into
(type, brand, full model code, size, price, price type, VAT, stock, minimum order). The app reads it cell by
cell and matches each line by brand + model code: no AI read, no guessing.

Columns and lists come from apps/web/src/cloud/quick-price-list.json, which the importer
(apps/web/src/cloud/quickPriceList.ts) also reads.

    python3 scripts/supplier-form/make_quick_price_list.py [output.xlsx]

Default output: apps/web/public/ARMINO4_Quick_Price_List.xlsx. Needs openpyxl.
"""
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parents[2]
QPL = json.loads((ROOT / "apps/web/src/cloud/quick-price-list.json").read_text(encoding="utf-8"))
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "apps/web/public/ARMINO4_Quick_Price_List.xlsx"
ENTRY_ROWS = 400
HEAD_ROW = 8

NAVY, REQ, EXAMPLE, WHITE, BLACK = "0B2545", "9C2A00", "FFF2CC", "FFFFFF", "000000"
thin = Side(style="thin", color="5A6473")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)


def font(size=12, bold=False, color=BLACK, italic=False):
    return Font(name="Calibri", size=size, bold=bold, color=color, italic=italic)


wb = Workbook()
ws = wb.active
ws.title = QPL["sheet"]

lists = wb.create_sheet("Lists")
ranges = {}
for i, (name, values) in enumerate(QPL["lists"].items(), start=1):
    col = get_column_letter(i)
    lists.cell(row=1, column=i, value=name)
    for r, v in enumerate(values, start=2):
        lists.cell(row=r, column=i, value=v)
    ranges[name] = f"Lists!${col}$2:${col}${len(values) + 1}"
lists.sheet_state = "hidden"

ws["A1"] = f"{QPL['title']}  ({QPL['formId']})"
ws["A1"].font = font(16, True, NAVY)
for r, f in enumerate(QPL["fields"], start=2):
    a = ws.cell(row=r, column=1, value=f"{f['label']}{' *' if f['required'] else ''}")
    a.font = font(12, True)
    b = ws.cell(row=r, column=2)
    b.border = BORDER
    b.fill = PatternFill("solid", fgColor=WHITE)
    if f["key"] != "supplier":
        b.number_format = "yyyy-mm-dd"
    if f.get("help"):
        ws.cell(row=r, column=3, value=f["help"]).font = font(11, italic=True)
ws["A6"] = ("One line per item. Copy your price list here, one product per row. Type the FULL model code "
            "(not just '630 W'): lines are matched to products by brand + model code. Columns with * are required. "
            "Row 9 is an example: type over it.")
ws["A6"].font = font(11)
ws["A6"].alignment = Alignment(wrap_text=True, vertical="top")
ws.merge_cells(start_row=6, start_column=1, end_row=6, end_column=len(QPL["columns"]))
ws.row_dimensions[6].height = 48

for c, col in enumerate(QPL["columns"], start=1):
    cell = ws.cell(row=HEAD_ROW, column=c, value=f"{col['label']}{' *' if col['required'] else ''}")
    cell.font = font(12, True, WHITE)
    cell.fill = PatternFill("solid", fgColor=REQ if col["required"] else NAVY)
    cell.alignment = Alignment(wrap_text=True, vertical="center")
    cell.border = BORDER
    if col.get("help"):
        cell.comment = Comment(col["help"], "ARMINO4")
    ws.column_dimensions[get_column_letter(c)].width = col["width"]
    ex = ws.cell(row=HEAD_ROW + 1, column=c, value=col.get("example") or None)
    ex.fill = PatternFill("solid", fgColor=EXAMPLE)
    ex.border = BORDER
    ex.font = font(12)
    for r in range(HEAD_ROW + 2, HEAD_ROW + 1 + ENTRY_ROWS):
        ws.cell(row=r, column=c).border = BORDER
    if col.get("list"):
        dv = DataValidation(type="list", formula1=f"={ranges[col['list']]}", allow_blank=True)
        dv.error = "Pick from the list."
        ws.add_data_validation(dv)
        dv.add(f"{get_column_letter(c)}{HEAD_ROW + 1}:{get_column_letter(c)}{HEAD_ROW + ENTRY_ROWS}")
ws.row_dimensions[HEAD_ROW].height = 34
ws.freeze_panes = ws.cell(row=HEAD_ROW + 1, column=1)
ws.column_dimensions["A"].width = max(ws.column_dimensions["A"].width, 22)

OUT.parent.mkdir(parents=True, exist_ok=True)
wb.save(OUT)
print(OUT)
