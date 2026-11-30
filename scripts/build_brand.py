"""Export NEXBIZOS vector artwork, icons, the PDF guide, and the handoff ZIP."""

import argparse
import json
import os
import re
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from PIL import Image, ImageDraw
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parents[1]
BRAND = json.loads((ROOT / "brand/brand.json").read_text(encoding="utf-8"))
NAVY = BRAND["colours"]["midnightNavy"]
BLUE = BRAND["colours"]["electricBlue"]
CLOUD = BRAND["colours"]["cloudWhite"]
TEAL = BRAND["colours"]["intelligenceTeal"]
PALE_BLUE = "#B7CCFF"
LIGHT_BLUE = "#93B4FF"
MUTED = "#475569"
PALE_MUTED = "#B8C7DC"
DEEP_PANEL = "#151F34"
DARK_BORDER = "#293954"
LIGHT_BORDER = "#DCE5F0"
WHITE = "#FFFFFF"

BODY = [(0, 16), (16, 0), (56, 40), (56, 33), (72, 17), (72, 56),
        (56, 72), (16, 32), (16, 56), (0, 72)]
TERMINAL = [(56, 16), (72, 0), (72, 9), (56, 25)]
SMALL_MARK = [(0, 16), (16, 0), (56, 40), (56, 16), (72, 0), (72, 56),
              (56, 72), (16, 32), (16, 56), (0, 72)]

# Outlined letters use the same 42-unit cap height and 8-unit stem as a base.
GLYPHS = {
    "N": (34, "M 0 42 L 0 0 L 8 0 L 26 28 L 26 0 L 34 0 L 34 42 L 26 42 L 8 14 L 8 42 Z"),
    "E": (29, "M 0 0 L 29 0 L 29 7 L 8 7 L 8 17 L 25 17 L 25 24 L 8 24 L 8 35 L 29 35 L 29 42 L 0 42 Z"),
    "X": (36, "M 0 0 L 10 0 L 18 14 L 27 0 L 36 0 L 23 20 L 36 42 L 26 42 L 17.5 27 L 9 42 L 0 42 L 12.5 21 Z"),
    "B": (33, "M 0 0 L 18 0 C 27 0 31.5 4 31.5 11 C 31.5 15 29.5 18 26 19.9 C 30.5 21.3 33 25 33 30 C 33 38 28 42 18.5 42 L 0 42 Z M 8 7 L 8 17 L 17.2 17 C 21.3 17 23.5 15 23.5 12 C 23.5 8.7 21.6 7 17.2 7 Z M 8 24 L 8 35 L 18 35 C 22.8 35 25 33 25 29.5 C 25 26 22.9 24 18 24 Z"),
    "I": (8, "M 0 0 L 8 0 L 8 42 L 0 42 Z"),
    "Z": (33, "M 1 0 L 33 0 L 33 6 L 11 35 L 33 35 L 33 42 L 0 42 L 0 36 L 22 7 L 1 7 Z"),
    "O": (37, "M 18.5 -0.6 C 30.1 -0.6 37 7 37 21 C 37 35 30.1 42.6 18.5 42.6 C 6.9 42.6 0 35 0 21 C 0 7 6.9 -0.6 18.5 -0.6 Z M 18.5 6.8 C 11.6 6.8 8.2 11.8 8.2 21 C 8.2 30.2 11.6 35.2 18.5 35.2 C 25.4 35.2 28.8 30.2 28.8 21 C 28.8 11.8 25.4 6.8 18.5 6.8 Z"),
    "S": (33, "M 16.8 -0.6 C 23.5 -0.6 28.8 1.4 32.6 5.2 L 27.8 10.7 C 24.6 7.9 21.3 6.5 16.8 6.5 C 12.3 6.5 9.7 8.4 9.7 11.3 C 9.7 14 11.6 15.3 16.5 16.5 L 21.1 17.7 C 29.3 19.8 33 23.2 33 29.9 C 33 37.8 27 42.6 17 42.6 C 9.8 42.6 3.9 40.2 0 35.8 L 5 30.3 C 8.6 33.9 12.6 35.5 17.2 35.5 C 22 35.5 24.9 33.7 24.9 30.3 C 24.9 27.8 23.2 26.4 18 25 L 13 23.8 C 5.5 22 1.7 18.1 1.7 11.8 C 1.7 3.9 7.8 -0.6 16.8 -0.6 Z"),
}

WORD_GAP = 8
WORD_WIDTH = sum(GLYPHS[letter][0] + WORD_GAP for letter in BRAND["name"]) - WORD_GAP
LOCKUP_WORD_X = 107
LOCKUP_WIDTH = LOCKUP_WORD_X + WORD_WIDTH + 12
PAGE_WIDTH, PAGE_HEIGHT = 612, 792
MARGIN = 46
TEXT_WIDTH = PAGE_WIDTH - 2 * MARGIN


def polygon_path(points):
    coordinates = " L ".join(f"{x} {y}" for x, y in points)
    return f"M {coordinates} Z"


def word_paths():
    x = 0
    for letter in BRAND["name"]:
        width, path = GLYPHS[letter]
        yield x, path
        x += width + WORD_GAP


def svg_file(key, width, height, label, artwork):
    target = ROOT / "brand" / BRAND["assets"][key]
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'role="img" aria-labelledby="title">\n  <title id="title">{escape(label)}</title>\n'
        f'{artwork}\n</svg>\n', encoding="utf-8", newline="\n"
    )


def svg_symbol(primary, accent, animate=False):
    terminal_class = ' class="terminal"' if animate else ""
    return (f'<path fill="{primary}" d="{polygon_path(BODY)}"/>\n'
            f'<path{terminal_class} fill="{accent}" d="{polygon_path(TERMINAL)}"/>')


def svg_wordmark(colour):
    return "\n".join(f'<path fill="{colour}" fill-rule="evenodd" transform="translate({x} 0)" d="{path}"/>'
                     for x, path in word_paths())


def export_vector_art():
    variants = (
        ("lockup", "symbol", BLUE, BLUE, NAVY),
        ("lockupReverse", "symbolReverse", LIGHT_BLUE, PALE_BLUE, CLOUD),
        ("lockupMono", "symbolMono", "#000000", "#000000", "#000000"),
    )
    for lockup, symbol, primary, accent, ink in variants:
        icon = svg_symbol(primary, accent)
        svg_file(symbol, 88, 88, "NEXBIZOS symbol", f'<g transform="translate(8 8)">\n{icon}\n</g>')
        svg_file(lockup, LOCKUP_WIDTH, 96, "NEXBIZOS",
                 f'<g transform="translate(12 12)">\n{icon}\n</g>\n'
                 f'<g transform="translate({LOCKUP_WORD_X} 27)">\n{svg_wordmark(ink)}\n</g>')
    svg_file("wordmark", WORD_WIDTH + 20, 58, "NEXBIZOS wordmark",
             f'<g transform="translate(10 8)">\n{svg_wordmark(NAVY)}\n</g>')
    svg_file("faviconSvg", 96, 96, "NEXBIZOS favicon",
             f'<rect width="96" height="96" rx="20" fill="{BLUE}"/>\n'
             f'<path fill="{CLOUD}" transform="translate(18 18) scale(.833333333)" d="{polygon_path(SMALL_MARK)}"/>')
    styles = ('<style>\n'
              '  @media (prefers-reduced-motion: no-preference) {\n'
              '    .terminal { animation: signal 1.4s ease-in-out infinite alternate; }\n'
              '  }\n'
              '  @keyframes signal { from { opacity: .25; } to { opacity: 1; } }\n'
              '</style>')
    svg_file("loading", 96, 96, "NEXBIZOS loading",
             f'{styles}\n<rect width="96" height="96" rx="20" fill="{BLUE}"/>\n'
             f'<g transform="translate(18 18) scale(.833333333)">\n'
             f'{svg_symbol(CLOUD, PALE_BLUE, animate=True)}\n</g>')


def raster_icon(size, mark_fraction, *, favicon=False):
    high = size * 4
    background = (0, 0, 0, 0) if favicon else BLUE
    image = Image.new("RGBA" if favicon else "RGB", (high, high), background)
    draw = ImageDraw.Draw(image)
    if favicon:
        draw.rounded_rectangle((0, 0, high - 1, high - 1), radius=high * 20 / 96, fill=BLUE)
    mark_side = high * mark_fraction
    inset = (high - mark_side) / 2
    pieces = [(SMALL_MARK, CLOUD)] if favicon else [(BODY, CLOUD), (TERMINAL, PALE_BLUE)]
    for points, colour in pieces:
        draw.polygon([(inset + x * mark_side / 72, inset + y * mark_side / 72) for x, y in points], fill=colour)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def export_raster_art():
    outputs = (
        ("appIcon192", 192, .53), ("appIcon512", 512, .53),
        ("appIconMaskable", 512, .48), ("appleTouchIcon", 180, .53),
        ("socialAvatar", 1024, .50),
    )
    for key, size, fraction in outputs:
        raster_icon(size, fraction).save(ROOT / "brand" / BRAND["assets"][key], optimize=True)
    favicon_sizes = (16, 32, 48)
    icons = [raster_icon(size, .625, favicon=True) for size in favicon_sizes]
    icons[-1].save(ROOT / "brand" / BRAND["assets"]["faviconIco"],
                   sizes=[(size, size) for size in favicon_sizes], append_images=icons[:-1])


def ink(doc, colour):
    doc.setFillColor(HexColor(colour))


def box(doc, x, top, width, height, colour, *, radius=0, line=None):
    ink(doc, colour)
    if line:
        doc.setStrokeColor(HexColor(line))
        doc.setLineWidth(.7)
    if radius:
        doc.roundRect(x, PAGE_HEIGHT - top - height, width, height, radius, fill=1, stroke=bool(line))
    else:
        doc.rect(x, PAGE_HEIGHT - top - height, width, height, fill=1, stroke=bool(line))


def rule(doc, x, top, width, colour):
    doc.setStrokeColor(HexColor(colour))
    doc.setLineWidth(.7)
    doc.line(x, PAGE_HEIGHT - top, x + width, PAGE_HEIGHT - top)


def label(doc, value, x, baseline, *, colour=BLUE, size=9):
    item = doc.beginText(x, PAGE_HEIGHT - baseline)
    item.setFont("BrandSemi", size)
    item.setCharSpace(1.35)
    item.setFillColor(HexColor(colour))
    item.textOut(value)
    item.setCharSpace(0)
    doc.drawText(item)


def text(doc, value, x, baseline, size, *, colour=NAVY, font="BrandRegular"):
    ink(doc, colour)
    doc.setFont(font, size)
    doc.drawString(x, PAGE_HEIGHT - baseline, value)


def paragraph(doc, value, x, baseline, width, *, size=11, leading=16, colour=MUTED, font="BrandRegular"):
    lines = []
    current = ""
    for word in value.split():
        trial = f"{current} {word}" if current else word
        if current and pdfmetrics.stringWidth(trial, font, size) > width:
            lines.append(current)
            current = word
        else:
            current = trial
    if current:
        lines.append(current)
    for line in lines:
        text(doc, line, x, baseline, size, colour=colour, font=font)
        baseline += leading
    return baseline


def path_on_page(doc, data, x, top, scale, colour):
    values = iter(re.findall(r"[MLCZ]|-?\d+(?:\.\d+)?", data))
    path = doc.beginPath()
    for command in values:
        if command == "Z":
            path.close()
            continue
        pairs = 3 if command == "C" else 1
        coordinates = []
        for _ in range(pairs):
            coordinates.extend((x + float(next(values)) * scale,
                                PAGE_HEIGHT - (top + float(next(values)) * scale)))
        operation = {"M": path.moveTo, "L": path.lineTo, "C": path.curveTo}[command]
        operation(*coordinates)
    ink(doc, colour)
    doc.drawPath(path, fill=1, stroke=0, fillMode=0)


def symbol(doc, x, top, size, primary, accent):
    path_on_page(doc, polygon_path(BODY), x, top, size / 72, primary)
    path_on_page(doc, polygon_path(TERMINAL), x, top, size / 72, accent)


def wordmark(doc, x, top, scale, colour):
    for dx, outline in word_paths():
        path_on_page(doc, outline, x + dx * scale, top, scale, colour)


def lockup(doc, x, top, width, primary, accent, letters):
    scale = width / LOCKUP_WIDTH
    symbol(doc, x + 12 * scale, top + 12 * scale, 72 * scale, primary, accent)
    wordmark(doc, x + LOCKUP_WORD_X * scale, top + 27 * scale, scale, letters)


def footer(doc, number, *, dark=False):
    muted = PALE_MUTED if dark else MUTED
    rule(doc, MARGIN, 741, TEXT_WIDTH, DARK_BORDER if dark else LIGHT_BORDER)
    label(doc, "NEXBIZOS   /   BRAND IDENTITY", MARGIN, 761, colour=muted, size=8)
    label(doc, f"{number:02d} / 05", PAGE_WIDTH - 96, 761, colour=muted, size=8)


def section(doc, subtitle, headline, description, *, dark=False):
    box(doc, 0, 0, PAGE_WIDTH, PAGE_HEIGHT, NAVY if dark else CLOUD)
    label(doc, subtitle, MARGIN, 62, colour=LIGHT_BLUE if dark else BLUE)
    text(doc, headline, MARGIN, 111, 37, colour=CLOUD if dark else NAVY, font="BrandBold")
    paragraph(doc, description, MARGIN, 139, TEXT_WIDTH - 18, colour=PALE_MUTED if dark else MUTED)


def cover(doc):
    box(doc, 0, 0, PAGE_WIDTH, PAGE_HEIGHT, NAVY)
    label(doc, "NEXZEK TECHNOLOGY", MARGIN, 64, colour=PALE_MUTED)
    label(doc, "BRAND IDENTITY", 452, 64, colour=PALE_MUTED)
    rule(doc, MARGIN, 83, TEXT_WIDTH, DARK_BORDER)
    box(doc, MARGIN, 114, TEXT_WIDTH, 325, DEEP_PANEL, radius=18, line=DARK_BORDER)
    for top in (169, 223, 277, 331, 385):
        rule(doc, MARGIN + 24, top, TEXT_WIDTH - 48, DARK_BORDER)
    symbol(doc, (PAGE_WIDTH - 214) / 2, 169, 214, LIGHT_BLUE, PALE_BLUE)
    wordmark(doc, MARGIN, 478, 1.43, CLOUD)
    text(doc, BRAND["shortDescriptor"], MARGIN, 577, 27, colour=CLOUD, font="BrandSemi")
    text(doc, BRAND["primaryTagline"], MARGIN, 616, 17, colour=PALE_MUTED)
    label(doc, BRAND["secondaryTagline"].upper(), MARGIN, 665, colour=LIGHT_BLUE, size=11)
    text(doc, BRAND["endorsement"], MARGIN, 711, 10, colour=PALE_MUTED)
    footer(doc, 1, dark=True)


def logo_page(doc):
    section(doc, "LOGO", "The geometric N",
            "The continuous form and detached terminal represent connected operations, movement and the flow of information across the business.")
    box(doc, MARGIN, 182, TEXT_WIDTH, 151, WHITE, radius=13, line=LIGHT_BORDER)
    lockup(doc, 129, 205, 352, BLUE, BLUE, NAVY)
    label(doc, "PRIMARY LOCKUP", 62, 313, colour=MUTED, size=8)

    half = 253
    for x, background, line, sign, mark, end, letters in (
        (MARGIN, NAVY, NAVY, "REVERSE LOCKUP", LIGHT_BLUE, PALE_BLUE, CLOUD),
        (MARGIN + 267, WHITE, LIGHT_BORDER, "MONO LOCKUP", "#000000", "#000000", "#000000"),
    ):
        box(doc, x, 347, half, 110, background, radius=12, line=line)
        lockup(doc, x + 22, 368, 210, mark, end, letters)
        label(doc, sign, x + 16, 439, colour=PALE_MUTED if background == NAVY else MUTED, size=8)

    box(doc, MARGIN, 478, 119, 116, BLUE, radius=22)
    symbol(doc, MARGIN + 28, 505, 63, CLOUD, PALE_BLUE)
    label(doc, "STANDALONE SYMBOL", 191, 498)
    text(doc, "App icon, sidebar and social avatar", 191, 524, 16, font="BrandSemi")
    paragraph(doc, "Use the split N at 24 px and above. Use the simplified favicon on smaller surfaces.",
              191, 549, 343)
    rule(doc, MARGIN, 618, TEXT_WIDTH, LIGHT_BORDER)
    text(doc, "Clear space", MARGIN, 650, 14, font="BrandSemi")
    paragraph(doc, "Keep at least one quarter of the symbol height free on every side.",
              MARGIN, 674, 224)
    text(doc, "Minimum lockup", 313, 650, 14, font="BrandSemi")
    paragraph(doc, "Use the full artwork at 144 px or wider. Keep its original proportions.",
              313, 674, 236)
    footer(doc, 2)


def system_page(doc):
    section(doc, "COLOUR & TYPE", "The visual system",
            "Electric Blue carries the identity. Intelligence Teal is reserved for insights, automation, success and positive performance.")
    swatches = (
        ("Midnight Navy", NAVY, "Primary ink / dark surfaces", CLOUD),
        ("Electric Blue", BLUE, "Brand colour / action", CLOUD),
        ("Cloud White", CLOUD, "Light surfaces / reverse type", NAVY),
        ("Intelligence Teal", TEAL, "Intelligence / positive status", NAVY),
    )
    for index, (name, colour, role, foreground) in enumerate(swatches):
        x = MARGIN + (index % 2) * 267
        top = 181 + (index // 2) * 121
        box(doc, x, top, 253, 108, colour, radius=12, line=LIGHT_BORDER if colour == CLOUD else None)
        text(doc, name, x + 16, top + 30, 17, colour=foreground, font="BrandSemi")
        label(doc, colour, x + 16, top + 53, colour=foreground, size=10)
        text(doc, role, x + 16, top + 84, 10, colour=foreground)

    rule(doc, MARGIN, 428, TEXT_WIDTH, LIGHT_BORDER)
    label(doc, "PRODUCT TYPOGRAPHY", MARGIN, 455)
    text(doc, "Segoe UI / System sans", MARGIN, 493, 29, font="BrandBold")
    text(doc, "Lead with clear actions. Align comparable figures.", MARGIN, 522, 12, colour=MUTED)

    box(doc, MARGIN, 553, TEXT_WIDTH, 155, WHITE, radius=12, line=LIGHT_BORDER)
    box(doc, 62, 571, 235, 70, CLOUD, radius=8, line=LIGHT_BORDER)
    box(doc, 315, 571, 235, 70, NAVY, radius=8)
    label(doc, "LIGHT THEME", 74, 592, colour=MUTED, size=8)
    label(doc, "DARK THEME", 327, 592, colour=PALE_MUTED, size=8)
    text(doc, "Review recommendations", 74, 618, 13, colour="#1D4ED8", font="BrandSemi")
    text(doc, "Review recommendations", 327, 618, 13, colour=LIGHT_BLUE, font="BrandSemi")
    paragraph(doc, "Use the semantic tokens for text and focus states. Pair status colour with a clear label or icon.",
              62, 666, 472)
    footer(doc, 3)


def ecosystem_page(doc):
    section(doc, "PLATFORM", "One business platform",
            "From the first sale to the next branch, the modules share business records, permissions and workflows.")
    label(doc, "NEX", MARGIN, 183)
    label(doc, "BIZ", 231, 183)
    label(doc, "OS", 405, 183)
    text(doc, "Next-generation", MARGIN, 205, 13, font="BrandSemi")
    text(doc, "Business", 231, 205, 13, font="BrandSemi")
    text(doc, "Operating System", 405, 205, 13, font="BrandSemi")
    modules = (
        ("Commerce", "POS, store and orders"), ("Inventory", "Stock and warehouses"),
        ("Finance", "Accounting and cash flow"), ("Customers", "CRM and loyalty"),
        ("People", "HR, payroll and teams"), ("Operations", "Tasks and workflows"),
        ("Intelligence", "Analytics and AI"), ("Automation", "Rules and Autopilot"),
        ("Procurement", "Suppliers and purchasing"), ("Marketing", "Segments and campaigns"),
        ("Logistics", "Fulfilment and deliveries"), ("Workforce", "Shifts and attendance"),
        ("Enterprise", "Multi-entity governance"),
    )
    box(doc, MARGIN, 230, TEXT_WIDTH, 357, WHITE, radius=13, line=LIGHT_BORDER)
    for index, (name, scope) in enumerate(modules):
        x = 63 + (index % 2) * 258
        baseline = 260 + (index // 2) * 47
        if index >= 2:
            rule(doc, x, baseline - 21, 227, LIGHT_BORDER)
        text(doc, name, x, baseline, 13, font="BrandSemi")
        text(doc, scope, x, baseline + 17, 10, colour=MUTED)

    label(doc, "INDUSTRY CONFIGURATIONS", MARGIN, 628)
    paragraph(doc, "Retail, restaurant, pharmacy, manufacturing and other editions configure the shared platform for their sector.",
              MARGIN, 651, 473, size=12, leading=17)
    text(doc, BRAND["promise"], MARGIN, 707, 13, font="BrandSemi")
    footer(doc, 4)


def autopilot_page(doc):
    section(doc, BRAND["intelligenceName"], "Business Autopilot",
            "Spot what needs attention, see the evidence and decide what happens next.", dark=True)
    label(doc, "ILLUSTRATIVE SCENARIO", MARGIN, 184, colour="#5EEAD4")
    text(doc, "Good afternoon. Here’s what needs your attention.",
         MARGIN, 218, 20, colour=CLOUD, font="BrandSemi")
    examples = (
        ("+18%", "Sales", "Compared with the previous comparable period.", "Generate report"),
        ("7 products", "At risk of a stockout", "Based on sales velocity and available stock.", "Draft purchase order"),
        ("₦2.4m", "Outstanding receivables", "12 customer invoices require follow-up.", "Draft payment reminders"),
        ("23 customers", "Due for re-engagement", "These customers haven’t purchased recently.", "Draft campaign"),
    )
    for index, (figure, heading, evidence, action) in enumerate(examples):
        x = MARGIN + (index % 2) * 267
        top = 242 + (index // 2) * 149
        box(doc, x, top, 253, 137, DEEP_PANEL, radius=12, line=DARK_BORDER)
        text(doc, figure, x + 15, top + 34, 22, colour="#5EEAD4" if index == 0 else CLOUD, font="BrandBold")
        text(doc, heading, x + 15, top + 60, 12, colour=CLOUD, font="BrandSemi")
        paragraph(doc, evidence, x + 15, top + 80, 222, size=10, leading=13, colour=PALE_MUTED)
        text(doc, action, x + 15, top + 118, 10, colour=LIGHT_BLUE, font="BrandSemi")

    box(doc, MARGIN, 561, TEXT_WIDTH, 137, "#102C32", radius=12, line="#28565A")
    label(doc, "FROM INSIGHT TO ACTION", 62, 585, colour="#5EEAD4")
    text(doc, "Read → Analyse → Recommend → Draft → Approve → Execute",
         62, 615, 14, colour=CLOUD, font="BrandSemi")
    paragraph(doc, "Use permission-scoped business data, review the exact draft, approve consequential actions and record each execution outcome in the audit history.",
              62, 646, 478, colour=PALE_MUTED)
    footer(doc, 5, dark=True)


def export_guide(font_dir):
    for name, file in (("BrandRegular", "segoeui.ttf"), ("BrandSemi", "seguisb.ttf"),
                       ("BrandBold", "segoeuib.ttf")):
        pdfmetrics.registerFont(TTFont(name, str(font_dir / file)))
    target = ROOT / "output/pdf/NEXBIZOS-Brand-Identity.pdf"
    target.parent.mkdir(parents=True, exist_ok=True)
    doc = canvas.Canvas(str(target), pagesize=(PAGE_WIDTH, PAGE_HEIGHT), invariant=True)
    doc.setTitle("NEXBIZOS Brand Identity")
    doc.setAuthor(BRAND["owner"])
    doc.setSubject("Brand positioning, logo, colour, typography, ecosystem and Autopilot")
    for title, page in (("Brand identity", cover), ("The geometric N", logo_page),
                        ("The visual system", system_page), ("One business platform", ecosystem_page),
                        ("Business Autopilot", autopilot_page)):
        doc.bookmarkPage(title)
        doc.addOutlineEntry(title, title)
        page(doc)
        doc.showPage()
    doc.save()
    return target


def package_brand(guide):
    included = [ROOT / "README.md", ROOT / "brand/brand.json", ROOT / "brand/tokens.css", guide,
                *sorted((ROOT / "docs").glob("*.md")), Path(__file__).resolve()]
    included.extend(ROOT / "brand" / file for file in BRAND["assets"].values())
    target = ROOT / "output/NEXBIZOS-Brand-Kit.zip"
    with ZipFile(target, "w", ZIP_DEFLATED, compresslevel=9) as archive:
        for path in included:
            entry = ZipInfo(path.relative_to(ROOT).as_posix())
            entry.compress_type = ZIP_DEFLATED
            archive.writestr(entry, path.read_bytes())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font-dir", type=Path,
                        default=Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts")
    options = parser.parse_args()
    export_vector_art()
    export_raster_art()
    package_brand(export_guide(options.font_dir))


if __name__ == "__main__":
    main()
