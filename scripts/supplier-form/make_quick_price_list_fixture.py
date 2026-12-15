"""Filled-in Quick Price List for apps/web/test/quick-price-list.test.ts (run after make_quick_price_list.py)."""
import datetime
from pathlib import Path
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
wb = load_workbook(ROOT / "apps/web/public/ARMINO4_Quick_Price_List.xlsx")
ws = wb["Prices"]
ws["B2"] = "Angel Solar New Energy Corp"
ws["B3"] = datetime.date(2026, 12, 15)
heads = {ws.cell(row=8, column=c).value.rstrip(" *"): c for c in range(1, ws.max_column + 1)}
rows = [
    {"Type": "Panel", "Brand": "Jinko", "Full model code": "JKM630N-66HL4M-BDV", "Size (W / kW / kWh)": "630 W", "Price per piece (₱)": 5750,
     "Includes 12% VAT?": "Yes – includes 12% VAT", "Stock": "In stock", "Min order (pcs)": 36},
    {"Type": "Inverter", "Brand": "Solis", "Full model code": "S6-EH1P8K-L-PLUS", "Size (W / kW / kWh)": "8 kW", "Price per piece (₱)": "₱57,000",
     "Price type": "Installer / dealer price", "Includes 12% VAT?": "No – 12% VAT will be added", "Stock": "On order"},
    {"Type": "Panel", "Brand": "Trina", "Full model code": "TSM-625NEG19RC.20", "Price per piece (₱)": 5800, "Price type": "List / retail price",
     "Remarks": "pallet of 36"},
    {"Type": "Breaker / protection", "Brand": "Suntree", "Full model code": "SDB1-63 2P 32A", "Price per piece (₱)": 450,
     "Includes 12% VAT?": "Yes – includes 12% VAT"},
    # Missing price: left out with a note.
    {"Type": "Battery", "Brand": "Dyness", "Full model code": "PowerBrick SC"},
]
for i, vals in enumerate(rows):
    for k, v in vals.items():
        ws.cell(row=10 + i, column=heads[k], value=v)
out = ROOT / "apps/web/test/fixtures/quick-price-list-filled.xlsx"
wb.save(out)
print(out)
