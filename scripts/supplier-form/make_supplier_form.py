"""
ARMINO4 supplier price form (.xlsx) for panels, inverters and batteries (2026-12-08).

Columns, lists and example rows come from apps/web/src/cloud/supplier-form.json, the same file the app's
importer (apps/web/src/cloud/supplierForm.ts) reads, so the form and the importer cannot drift apart.

    python3 scripts/supplier-form/make_supplier_form.py [output.xlsx]

Default output: apps/web/public/ARMINO4_Supplier_Price_Form.xlsx (the download link on the Price list tab).
Needs openpyxl.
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
FORM = json.loads((ROOT / "apps/web/src/cloud/supplier-form.json").read_text(encoding="utf-8"))
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "apps/web/public/ARMINO4_Supplier_Price_Form.xlsx"
ENTRY_ROWS = 200

# High-contrast palette (Billy 2026-12-08: bright, readable, no grey text).
NAVY = "0B2545"
REQ = "9C2A00"  # required column headers: dark burnt orange, white text
EXAMPLE = "FFF2CC"  # pale yellow, black text
WHITE = "FFFFFF"
BLACK = "000000"
FONT = "Calibri"

thin = Side(style="thin", color="5A6473")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)


def header_text(c):
    return f"{c['label']}{' (' + c['unit'] + ')' if c.get('unit') else ''}{' *' if c['required'] else ''}"


def font(size=12, bold=False, color=BLACK, italic=False):
    return Font(name=FONT, size=size, bold=bold, color=color, italic=italic)


wb = Workbook()

# ---------------------------------------------------------------- Lists (hidden): dropdown sources
lists = wb.active
lists.title = "Lists"
list_ranges = {}
for i, (name, values) in enumerate(FORM["lists"].items(), start=1):
    col = get_column_letter(i)
    lists.cell(row=1, column=i, value=name)
    for r, v in enumerate(values, start=2):
        lists.cell(row=r, column=i, value=v)
    list_ranges[name] = f"Lists!${col}$2:${col}${len(values) + 1}"
lists.sheet_state = "hidden"

# ---------------------------------------------------------------- Instructions
ins = wb.create_sheet("Instructions", 0)
ins.sheet_view.showGridLines = False
ins.column_dimensions["A"].width = 4
ins.column_dimensions["B"].width = 120
lines = [
    (FORM["title"], font(20, True, NAVY)),
    ("Price list for solar panels, inverters and batteries", font(14, True)),
    ("", None),
    ("HOW TO FILL IN THIS FORM", font(14, True, NAVY)),
    ("1.  Supplier tab: type your company name and the price date (the date these prices are for).", font(12)),
    ("2.  Panels, Inverters and Batteries tabs: one row per model you sell. Leave a tab empty if you don't sell that item.", font(12)),
    ("3.  Copy the datasheet values for the EXACT model (e.g. the 625 W column, not the 610 W one). Use the units in the column header.", font(12)),
    ("4.  Columns with an orange header and * are required. Pick from the dropdown where there is one.", font(12)),
    ("5.  Price = price of ONE piece in pesos (numbers only, e.g. 6500). Say whether it includes 12% VAT.", font(12)),
    ("6.  The yellow EXAMPLE row shows the format. It is ignored on upload; do not delete it.", font(12)),
    ("7.  Send the filled-in file back together with the datasheet (PDF) of every model, and for hybrid inverters the maker's battery compatibility list.", font(12)),
    ("", None),
    ("WHY WE ASK FOR DATASHEET VALUES", font(14, True, NAVY)),
    ("Installers using ARMINO4 Solar Edition run safety checks on every design: string voltage on a cold morning (Voc and its temperature", font(12)),
    ("coefficient), MPPT voltage and current limits, PV-to-inverter ratio, phase, and battery voltage and compatibility. Wrong values = wrong design.", font(12)),
    ("New models are checked by the ARMINO4 team against the datasheet before installers rely on them.", font(12)),
    ("", None),
    ("UPLOAD", font(14, True, NAVY)),
    ("Suppliers with an ARMINO4 account: Price list tab > Upload your price list > choose this file. Otherwise send it to the installer who gave it to you.", font(12)),
    ("Keep the file as .xlsx. Do not rename the tabs or the column headers. You may add rows.", font(12)),
    ("", None),
    (f"Form ID: {FORM['formId']} (do not delete this line)", font(11, True)),
]
for r, (text, f) in enumerate(lines, start=2):
    c = ins.cell(row=r, column=2, value=text)
    if f:
        c.font = f
    c.alignment = Alignment(vertical="center", wrap_text=False)
ins.row_dimensions[2].height = 30

# ---------------------------------------------------------------- Supplier details
sup = wb.create_sheet("Supplier", 1)
sup.sheet_view.showGridLines = False
sup.column_dimensions["A"].width = 30
sup.column_dimensions["B"].width = 44
sup.column_dimensions["C"].width = 60
t = sup.cell(row=1, column=1, value="Supplier details")
t.font = font(18, True, NAVY)
sup.cell(row=2, column=1, value="Orange labels with * are required.").font = font(12, True)
for r, fdef in enumerate(FORM["supplierFields"], start=4):
    lab = sup.cell(row=r, column=1, value=fdef["label"])
    lab.font = font(12, True, WHITE)
    lab.fill = PatternFill("solid", fgColor=REQ if fdef["required"] else NAVY)
    lab.border = BORDER
    lab.alignment = Alignment(vertical="center")
    val = sup.cell(row=r, column=2)
    val.border = BORDER
    val.font = font(12)
    if fdef["kind"] == "date":
        val.number_format = "yyyy-mm-dd"
        dv = DataValidation(type="date", operator="greaterThan", formula1="DATE(2020,1,1)", allow_blank=not fdef["required"])
        dv.error = "Type a date, e.g. 2026-12-08."
        dv.errorTitle = "Date"
        dv.showErrorMessage = True
        sup.add_data_validation(dv)
        dv.add(val.coordinate)
    if fdef.get("required"):
        lab.value = f"{fdef['label']} *"
    hint = fdef.get("help") or (f"e.g. {fdef['example']}" if fdef.get("example") else "")
    h = sup.cell(row=r, column=3, value=hint)
    h.font = font(11, False, BLACK, italic=True)
    sup.row_dimensions[r].height = 22

# ---------------------------------------------------------------- one tab per category
for sdef in FORM["sheets"]:
    ws = wb.create_sheet(sdef["name"])
    cols = [{"key": "no", "label": "No.", "kind": "text", "required": False, "width": 9}] + sdef["columns"] + FORM["priceColumns"]
    last = get_column_letter(len(cols))
    ws.sheet_view.showGridLines = True
    ws.sheet_view.zoomScale = 100

    ws.merge_cells(f"A1:{last}1")
    ws["A1"] = f"{sdef['name']} – {FORM['title']}"
    ws["A1"].font = font(16, True, NAVY)
    ws.merge_cells(f"A2:{last}2")
    ws["A2"] = sdef["intro"]
    ws["A2"].font = font(12, True)
    ws.merge_cells(f"A3:{last}3")
    ws["A3"] = "Orange header with * = required. Hover over a header for help. The yellow EXAMPLE row is ignored on upload."
    ws["A3"].font = font(12)
    ws.row_dimensions[1].height = 26

    H = 4
    ws.row_dimensions[H].height = 48
    for i, c in enumerate(cols, start=1):
        cell = ws.cell(row=H, column=i, value=header_text(c) if c["key"] != "no" else "No.")
        cell.font = font(12, True, WHITE)
        cell.fill = PatternFill("solid", fgColor=REQ if c["required"] else NAVY)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER
        ws.column_dimensions[get_column_letter(i)].width = c.get("width", 14)
        if c.get("help"):
            cell.comment = Comment(c["help"], "ARMINO4", width=260, height=90)

    # Example row (ignored on upload).
    E = H + 1
    example = {c["key"]: c.get("example", "") for c in sdef["columns"]}
    example.update(sdef["examplePrice"])
    example["no"] = "EXAMPLE"
    for i, c in enumerate(cols, start=1):
        v = example.get(c["key"], "")
        cell = ws.cell(row=E, column=i, value=v if v != "" else None)
        cell.font = font(12, c["key"] == "no", BLACK, italic=c["key"] != "no")
        cell.fill = PatternFill("solid", fgColor=EXAMPLE)
        cell.border = BORDER
        cell.alignment = Alignment(vertical="center")

    # Entry rows.
    first, end = E + 1, E + ENTRY_ROWS
    for r in range(first, end + 1):
        for i, c in enumerate(cols, start=1):
            cell = ws.cell(row=r, column=i, value=(r - E) if c["key"] == "no" else None)
            cell.border = BORDER
            cell.font = font(12, c["key"] == "no")
            if c["kind"] in ("number", "integer") and c["key"] == "price":
                cell.number_format = "#,##0.00"

    # Validation per column (entry rows only).
    for i, c in enumerate(cols, start=1):
        col = get_column_letter(i)
        rng = f"{col}{first}:{col}{end}"
        dv = None
        if c["kind"] == "list":
            dv = DataValidation(type="list", formula1=f"={list_ranges[c['list']]}", allow_blank=True)
            dv.error = "Pick a value from the dropdown list."
        elif c["kind"] in ("number", "integer"):
            dv = DataValidation(
                type="decimal" if c["kind"] == "number" else "whole",
                operator="between",
                formula1=str(c.get("min", 0)),
                formula2=str(c.get("max", 10000000)),
                allow_blank=True,
            )
            unit = f" {c['unit']}" if c.get("unit") else ""
            dv.error = f"Type a number from {c.get('min')} to {c.get('max')}{unit}, numbers only." + (f" {c['help']}" if c.get("help") else "")
        if dv:
            dv.errorTitle = c["label"]
            dv.showErrorMessage = True
            if c.get("help"):
                dv.prompt = c["help"]
                dv.promptTitle = c["label"]
                dv.showInputMessage = True
            ws.add_data_validation(dv)
            dv.add(rng)

    ws.freeze_panes = ws.cell(row=E, column=4)  # No., Brand and Model stay visible
    ws.auto_filter.ref = f"A{H}:{last}{end}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = f"{H}:{H}"
    ws.oddFooter.center.text = f"{sdef['name']} – page &P of &N"
    ws.oddHeader.left.text = FORM["title"]

wb.move_sheet("Lists", offset=len(wb.sheetnames))
wb.active = 0
OUT.parent.mkdir(parents=True, exist_ok=True)
wb.save(OUT)
print(f"Saved {OUT}")
