"""Filled-in copy of the supplier form for apps/web/test/supplier-form.test.ts (run after make_supplier_form.py)."""
import datetime
from pathlib import Path
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
wb = load_workbook(ROOT / "apps/web/public/ARMINO4_Supplier_Price_Form.xlsx")
s = wb["Supplier"]
# By label in column A, so adding a supplier field doesn't shift the test values.
row = {str(c.value).rstrip(" *"): c.row for c in s["A"] if c.value}
s.cell(row["Company name"], 2, "Test Solar Trading")
s.cell(row["Address"], 2, "123 Rizal Ave., Quezon City")
s.cell(row["Price date"], 2, datetime.date(2026, 12, 8))
s.cell(row["Prices valid until"], 2, datetime.date(2027, 1, 31))

def fill(ws, row, values):
    heads = {ws.cell(row=4, column=c).value.rstrip(" *"): c for c in range(1, ws.max_column + 1)}
    for k, v in values.items():
        ws.cell(row=row, column=heads[k], value=v)

p = wb["Panels"]
fill(p, 6, {"Brand": "JA Solar", "Model code": "JAM66D45-625/LB", "Rated power Pmax (W)": 625, "Open-circuit voltage Voc (V)": 48.7,
            "Max-power voltage Vmp (V)": 40.45, "Short-circuit current Isc (A)": 16.15, "Max-power current Imp (A)": 15.45,
            "Temp. coefficient of Voc (%/°C)": -0.25, "Temp. coefficient of Pmax (%/°C)": -0.29, "Length (mm)": 2382, "Width (mm)": 1134,
            "Product warranty (years)": 12, "Unit price per piece (₱)": 6720, "Price includes 12% VAT?": "Yes – includes 12% VAT",
            "Minimum order (pcs)": 36, "PH warranty support": "Yes – maker's PH service center", "PH warranty contact / service center": "JA Manila"})
# Voc and Vmp swapped, no Voc coefficient.
fill(p, 7, {"Brand": "Acme", "Model code": "AC-600", "Rated power Pmax (W)": 600, "Open-circuit voltage Voc (V)": 41,
            "Max-power voltage Vmp (V)": 49, "Short-circuit current Isc (A)": 15.6, "Max-power current Imp (A)": 14.6,
            "Length (mm)": 2382, "Width (mm)": 1134, "Unit price per piece (₱)": "5,500", "Price includes 12% VAT?": "No – 12% VAT will be added"})
i = wb["Inverters"]
fill(i, 6, {"Brand": "Deye", "Model code": "SUN-12K-SG06LP1-EU-CM3", "Grid phase": "Single-phase", "Rated AC output power (kW)": 12,
            "Inverter type": "Hybrid – 48 V battery (LV)", "Battery voltage range – min (V)": 40, "Battery voltage range – max (V)": 60,
            "Number of MPPTs": 3, "Strings per MPPT": "2/2/1", "MPPT voltage range – min (V)": 150, "MPPT voltage range – max (V)": 425,
            "Max DC (PV) input voltage (V)": 500, "Max input current per MPPT (A)": "36/36/18", "Max short-circuit current per MPPT (A)": "54/54/27",
            "Max PV array power (kWp)": 19.2, "Unit price per piece (₱)": 85000, "Price includes 12% VAT?": "Yes – includes 12% VAT",
            "Stock": "On order", "PH warranty support": "Yes – we handle warranty claims", "Compatible batteries (brand + model)": "Dyness PowerBrick SC"})
b = wb["Batteries"]
fill(b, 6, {"Brand": "Dyness", "Model code": "PowerBrick SC", "Nominal voltage (V)": 51.2, "Capacity (Ah)": 314, "Energy (kWh)": 16.08,
            "Max continuous charge current (A)": 200, "Max continuous discharge current (A)": 200, "Depth of discharge (%)": 95,
            "Compatible inverter brands": "Deye; GoodWe", "Unit price per piece (₱)": 111000, "Price includes 12% VAT?": "Yes – includes 12% VAT",
            "PH warranty support": "No PH warranty support"})
out = ROOT / "apps/web/test/fixtures/supplier-form-filled.xlsx"
wb.save(out)
print(f"Saved {out}")

# Short form (Billy, 9 Dec 2026): the same rows with every datasheet column taken out; values come from datasheets.
import json
spec = json.loads((ROOT / "apps/web/src/cloud/supplier-form.json").read_text())
keep = {"Brand", "Model code"} | {c["label"] for c in spec["priceColumns"]}
for ws in (wb["Panels"], wb["Inverters"], wb["Batteries"]):
    hdr = next(r for r in ws.iter_rows() if any(str(c.value or "").rstrip(" *") == "Brand" for c in r))
    drop = [c.column for c in hdr if c.value and str(c.value) != "No." and not any(str(c.value).rstrip(" *").startswith(k) for k in keep)]
    for col in sorted(drop, reverse=True):
        ws.delete_cols(col)
out = ROOT / "apps/web/test/fixtures/supplier-form-short.xlsx"
wb.save(out)
print(f"Saved {out}")
