from __future__ import annotations

import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


BASE = Path(__file__).resolve().parent
MD_PATH = BASE / "迹忆-旅行足迹墙-搭建与迭代过程说明.md"
DOCX_PATH = BASE / "迹忆-旅行足迹墙-搭建与迭代过程说明.docx"
DIAGRAM = BASE / "系统架构图.png"

INK = "1B323D"
MUTED = "5D7780"
TEAL = "245E6B"
TEAL_DARK = "173B47"
LINE = "C9DDE2"
PALE = "F1F7F8"

BODY_EA = "宋体"
BODY_LATIN = "Calibri"
HEAD_EA = "微软雅黑"
HEAD_LATIN = "Calibri"


def set_run_font(run, east_asia: str, latin: str, size: float | None = None,
                 bold: bool | None = None, color: str | None = None):
    run.font.name = latin
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), east_asia)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = RGBColor.from_string(color)


def set_style_font(style, east_asia: str, latin: str, size: float,
                   bold: bool, color: str):
    style.font.name = latin
    style.element.get_or_add_rPr().get_or_add_rFonts().set(
        qn("w:eastAsia"), east_asia
    )
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.color.rgb = RGBColor.from_string(color)


def shade_cell(cell, fill: str):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)


def set_table_borders(table, color: str = LINE, size: str = "5"):
    tbl_pr = table._tbl.tblPr
    existing = tbl_pr.find(qn("w:tblBorders"))
    if existing is not None:
        tbl_pr.remove(existing)
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        element = OxmlElement(f"w:{edge}")
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)
        borders.append(element)
    tbl_pr.append(borders)


def set_cell_margins(table, top=70, bottom=70, left=110, right=110):
    tbl_pr = table._tbl.tblPr
    margins = OxmlElement("w:tblCellMar")
    for name, value in (("top", top), ("left", left), ("bottom", bottom), ("right", right)):
        element = OxmlElement(f"w:{name}")
        element.set(qn("w:w"), str(value))
        element.set(qn("w:type"), "dxa")
        margins.append(element)
    tbl_pr.append(margins)


def set_row_no_split(row):
    tr_pr = row._tr.get_or_add_trPr()
    element = OxmlElement("w:cantSplit")
    element.set(qn("w:val"), "true")
    tr_pr.append(element)


def set_header_row(row):
    tr_pr = row._tr.get_or_add_trPr()
    element = OxmlElement("w:tblHeader")
    element.set(qn("w:val"), "true")
    tr_pr.append(element)


def add_page_field(paragraph, kind: str = "PAGE"):
    run = paragraph.add_run()
    set_run_font(run, BODY_EA, BODY_LATIN, size=8.5, color=MUTED)
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f" {kind} "
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    text = OxmlElement("w:t")
    text.text = "1"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(instr)
    run._r.append(separate)
    run._r.append(text)
    run._r.append(end)


def add_inline(paragraph, text: str, size: float = 10.5, color: str | None = None,
               base_bold: bool = False):
    pattern = re.compile(r"(\*\*.*?\*\*|`[^`]+`)")
    position = 0
    for match in pattern.finditer(text):
        if match.start() > position:
            run = paragraph.add_run(text[position:match.start()])
            set_run_font(run, BODY_EA, BODY_LATIN, size, base_bold, color)
        token = match.group(0)
        if token.startswith("**") and token.endswith("**"):
            run = paragraph.add_run(token[2:-2])
            set_run_font(run, BODY_EA, BODY_LATIN, size, True, color)
        else:
            run = paragraph.add_run(token[1:-1])
            set_run_font(run, "微软雅黑", "Consolas", max(size - 1.2, 8.5), base_bold, "1F5B6A")
        position = match.end()
    if position < len(text):
        run = paragraph.add_run(text[position:])
        set_run_font(run, BODY_EA, BODY_LATIN, size, base_bold, color)


def add_body_paragraph(doc: Document, text: str):
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.space_after = Pt(4)
    paragraph.paragraph_format.line_spacing = 1.42
    add_inline(paragraph, text)
    return paragraph


def add_list_paragraph(doc: Document, text: str, marker: str):
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.left_indent = Cm(0.72)
    paragraph.paragraph_format.first_line_indent = Cm(-0.48)
    paragraph.paragraph_format.space_after = Pt(2.5)
    paragraph.paragraph_format.line_spacing = 1.38
    run = paragraph.add_run(f"{marker} ")
    set_run_font(run, BODY_EA, BODY_LATIN, size=10.5, bold=True, color=TEAL)
    add_inline(paragraph, text)
    return paragraph


def add_table(doc: Document, rows: list[list[str]]):
    if not rows:
        return
    headers = rows[0]
    col_count = len(headers)
    table = doc.add_table(rows=0, cols=col_count)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table)
    set_cell_margins(table)

    if headers == ["层次", "技术", "在本项目中的用途"]:
        widths = [2.0, 5.1, 9.5]
    elif headers == ["方法", "路径", "作用"]:
        widths = [1.45, 6.1, 9.05]
    elif headers == ["问题", "原因", "解决方式", "结果"]:
        widths = [3.25, 4.05, 5.4, 3.9]
    elif headers == ["测试点", "验证内容", "结果"]:
        widths = [3.95, 8.1, 4.55]
    else:
        widths = [16.6 / col_count] * col_count

    def style_cell(cell, text: str, is_header: bool, row_index: int):
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER if is_header else WD_ALIGN_VERTICAL.TOP
        paragraph = cell.paragraphs[0]
        paragraph.paragraph_format.first_line_indent = Pt(0)
        paragraph.paragraph_format.space_before = Pt(0)
        paragraph.paragraph_format.space_after = Pt(0)
        paragraph.paragraph_format.line_spacing = 1.18
        add_inline(
            paragraph,
            text,
            size=9.0,
            color="FFFFFF" if is_header else INK,
            base_bold=is_header,
        )

    for row_index, row in enumerate(rows):
        table_row = table.add_row()
        set_row_no_split(table_row)
        if row_index == 0:
            set_header_row(table_row)
        for col_index in range(col_count):
            cell = table_row.cells[col_index]
            style_cell(cell, row[col_index], row_index == 0, row_index)
            cell.width = Cm(widths[col_index])
            if row_index == 0:
                shade_cell(cell, TEAL)
            elif row_index % 2 == 0:
                shade_cell(cell, "F3F8F9")
    for col_index, width in enumerate(widths):
        table.columns[col_index].width = Cm(width)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(2)
    spacer.paragraph_format.line_spacing = 1.0
    spacer.paragraph_format.first_line_indent = Pt(0)


def add_image_with_caption(doc: Document, path: Path, caption: str):
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.first_line_indent = Pt(0)
    paragraph.paragraph_format.space_before = Pt(6)
    paragraph.paragraph_format.space_after = Pt(3)
    run = paragraph.add_run()
    run.add_picture(str(path), width=Cm(15.9))
    caption_paragraph = doc.add_paragraph()
    caption_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    caption_paragraph.paragraph_format.first_line_indent = Pt(0)
    caption_paragraph.paragraph_format.space_after = Pt(8)
    run = caption_paragraph.add_run(caption)
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=9, color=MUTED)


def parse_markdown():
    lines = MD_PATH.read_text(encoding="utf-8").splitlines()
    blocks = []
    index = 0
    while index < len(lines):
        line = lines[index].rstrip()
        if not line.strip():
            index += 1
            continue
        if line.startswith("### "):
            blocks.append(("h2", line[4:].strip()))
            index += 1
            continue
        if line.startswith("## "):
            blocks.append(("h1", line[3:].strip()))
            index += 1
            continue
        image_match = re.match(r"!\[(.*?)\]\((.*?)\)", line)
        if image_match:
            blocks.append(("image", image_match.group(1), image_match.group(2)))
            index += 1
            continue
        if line.startswith("|"):
            table_lines = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                table_lines.append(lines[index].strip())
                index += 1
            rows = []
            for table_line in table_lines:
                cells = [cell.strip() for cell in table_line.strip("|").split("|")]
                if all(re.fullmatch(r":?-{3,}:?", cell) for cell in cells):
                    continue
                rows.append(cells)
            if rows:
                blocks.append(("table", rows))
            continue
        if re.match(r"^\d+\.\s+", line):
            blocks.append(("numbered", line))
            index += 1
            continue
        if line.startswith("- "):
            blocks.append(("bullet", line[2:].strip()))
            index += 1
            continue
        blocks.append(("paragraph", line.strip()))
        index += 1
    return blocks


def add_cover(doc: Document):
    banner = doc.add_table(rows=1, cols=1)
    banner.alignment = WD_TABLE_ALIGNMENT.LEFT
    banner.autofit = False
    set_table_borders(banner, color=TEAL_DARK)
    cell = banner.cell(0, 0)
    shade_cell(cell, TEAL_DARK)
    cell.width = Cm(16.6)
    paragraph = cell.paragraphs[0]
    paragraph.paragraph_format.space_before = Pt(5)
    paragraph.paragraph_format.space_after = Pt(5)
    paragraph.paragraph_format.line_spacing = 1
    paragraph.paragraph_format.first_line_indent = Pt(0)
    run = paragraph.add_run("FINAL DEFENSE  ·  2026")
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=10, color="DDEBEF")

    for _ in range(2):
        spacer = doc.add_paragraph()
        spacer.paragraph_format.space_after = Pt(0)
        spacer.paragraph_format.first_line_indent = Pt(0)

    eyebrow = doc.add_paragraph()
    eyebrow.alignment = WD_ALIGN_PARAGRAPH.LEFT
    eyebrow.paragraph_format.first_line_indent = Pt(0)
    eyebrow.paragraph_format.space_after = Pt(14)
    run = eyebrow.add_run("项目搭建与迭代过程说明")
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=18, bold=True, color=TEAL)

    title = doc.add_paragraph()
    title.paragraph_format.first_line_indent = Pt(0)
    title.paragraph_format.space_after = Pt(8)
    title.paragraph_format.line_spacing = 1.05
    run = title.add_run("迹忆 · 旅行足迹墙")
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=36, bold=True, color=TEAL_DARK)

    subtitle = doc.add_paragraph()
    subtitle.paragraph_format.first_line_indent = Pt(0)
    subtitle.paragraph_format.space_after = Pt(10)
    run = subtitle.add_run("一步步搭建，也一步步变成自己的地图")
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=14, color=MUTED)

    tagline = doc.add_paragraph()
    tagline.paragraph_format.first_line_indent = Pt(0)
    tagline.paragraph_format.space_before = Pt(22)
    tagline.paragraph_format.space_after = Pt(30)
    run = tagline.add_run("把走过的路，留在自己的地图上。")
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=15, color=TEAL)

    info = doc.add_table(rows=6, cols=2)
    info.autofit = False
    labels = ["课程名称", "学生姓名", "学　　号", "班　　级", "指导教师", "答辩日期"]
    for row_index, label in enumerate(labels):
        row = info.rows[row_index]
        row.cells[0].width = Cm(3.2)
        row.cells[1].width = Cm(12.4)
        left = row.cells[0].paragraphs[0]
        left.paragraph_format.first_line_indent = Pt(0)
        left.paragraph_format.space_after = Pt(12)
        run = left.add_run(label)
        set_run_font(run, HEAD_EA, HEAD_LATIN, size=11, color=MUTED)
        right = row.cells[1].paragraphs[0]
        right.paragraph_format.first_line_indent = Pt(0)
        right.paragraph_format.space_after = Pt(12)
        run = right.add_run("____________________________________")
        set_run_font(run, BODY_EA, BODY_LATIN, size=11, color=MUTED)

    doc.add_page_break()


def add_toc(doc: Document, headings: list[str]):
    paragraph = doc.add_paragraph(style="Heading 1")
    run = paragraph.add_run("目录")
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=18, bold=True, color=TEAL_DARK)

    for heading in headings:
        entry = doc.add_paragraph()
        entry.paragraph_format.left_indent = Cm(0.2)
        entry.paragraph_format.first_line_indent = Pt(0)
        entry.paragraph_format.space_after = Pt(6)
        entry.paragraph_format.line_spacing = 1.25
        run = entry.add_run(heading)
        set_run_font(run, BODY_EA, BODY_LATIN, size=11, color=INK)

    note = doc.add_paragraph()
    note.paragraph_format.first_line_indent = Pt(0)
    note.paragraph_format.space_before = Pt(22)
    note.paragraph_format.line_spacing = 1.3
    run = note.add_run(
        "说明：本文档依据项目的实际开发过程整理，按“需求变化—代码修改—验证结果”的顺序记录。"
    )
    set_run_font(run, BODY_EA, BODY_LATIN, size=9.5, color=MUTED)
    doc.add_page_break()


def add_header_footer(doc: Document):
    section = doc.sections[0]
    section.different_first_page_header_footer = True

    header = section.header
    header_paragraph = header.paragraphs[0]
    header_paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    header_paragraph.paragraph_format.space_after = Pt(0)
    run = header_paragraph.add_run("迹忆 · 旅行足迹墙   |   项目搭建与迭代过程说明")
    set_run_font(run, HEAD_EA, HEAD_LATIN, size=8.5, color=MUTED)
    p_pr = header_paragraph._p.get_or_add_pPr()
    p_bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "4")
    bottom.set(qn("w:space"), "5")
    bottom.set(qn("w:color"), LINE)
    p_bdr.append(bottom)
    p_pr.append(p_bdr)

    footer = section.footer
    footer_paragraph = footer.paragraphs[0]
    footer_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    footer_paragraph.paragraph_format.space_before = Pt(0)
    run = footer_paragraph.add_run("第 ")
    set_run_font(run, BODY_EA, BODY_LATIN, size=8.5, color=MUTED)
    add_page_field(footer_paragraph, "PAGE")
    run = footer_paragraph.add_run(" 页 / 共 ")
    set_run_font(run, BODY_EA, BODY_LATIN, size=8.5, color=MUTED)
    add_page_field(footer_paragraph, "NUMPAGES")
    run = footer_paragraph.add_run(" 页")
    set_run_font(run, BODY_EA, BODY_LATIN, size=8.5, color=MUTED)


def main():
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.2)
    section.bottom_margin = Cm(2.0)
    section.left_margin = Cm(2.2)
    section.right_margin = Cm(2.2)
    section.header_distance = Cm(1.1)
    section.footer_distance = Cm(1.0)

    styles = doc.styles
    normal = styles["Normal"]
    set_style_font(normal, BODY_EA, BODY_LATIN, 10.5, False, INK)
    normal.paragraph_format.line_spacing = 1.42
    normal.paragraph_format.space_after = Pt(4)
    normal.paragraph_format.first_line_indent = Pt(21)

    heading1 = styles["Heading 1"]
    set_style_font(heading1, HEAD_EA, HEAD_LATIN, 16.5, True, TEAL_DARK)
    heading1.paragraph_format.space_before = Pt(18)
    heading1.paragraph_format.space_after = Pt(8)
    heading1.paragraph_format.keep_with_next = True
    heading1.paragraph_format.first_line_indent = Pt(0)

    heading2 = styles["Heading 2"]
    set_style_font(heading2, HEAD_EA, HEAD_LATIN, 12.5, True, TEAL)
    heading2.paragraph_format.space_before = Pt(12)
    heading2.paragraph_format.space_after = Pt(5)
    heading2.paragraph_format.keep_with_next = True
    heading2.paragraph_format.first_line_indent = Pt(0)

    add_header_footer(doc)
    add_cover(doc)

    blocks = parse_markdown()
    headings = [text for kind, text in ((block[0], block[1]) for block in blocks) if kind == "h1"]
    add_toc(doc, headings)

    for block in blocks:
        kind = block[0]
        if kind == "h1":
            paragraph = doc.add_paragraph(style="Heading 1")
            run = paragraph.add_run(block[1])
            set_run_font(run, HEAD_EA, HEAD_LATIN, size=16.5, bold=True, color=TEAL_DARK)
        elif kind == "h2":
            paragraph = doc.add_paragraph(style="Heading 2")
            run = paragraph.add_run(block[1])
            set_run_font(run, HEAD_EA, HEAD_LATIN, size=12.5, bold=True, color=TEAL)
        elif kind == "image":
            path = BASE / block[2]
            caption = "图 1  系统架构与数据流" if path == DIAGRAM else f"图  {block[1]}"
            add_image_with_caption(doc, path, caption)
        elif kind == "table":
            add_table(doc, block[1])
        elif kind == "numbered":
            add_list_paragraph(doc, block[1], "")
        elif kind == "bullet":
            add_list_paragraph(doc, block[1], "•")
        else:
            add_body_paragraph(doc, block[1])

    settings = doc.settings.element
    update_fields = OxmlElement("w:updateFields")
    update_fields.set(qn("w:val"), "true")
    settings.append(update_fields)

    doc.core_properties.title = "迹忆 · 旅行足迹墙 - 项目搭建与迭代过程说明"
    doc.core_properties.subject = "期末答辩材料"
    doc.core_properties.author = "迹忆项目"
    doc.save(DOCX_PATH)
    print(DOCX_PATH)


if __name__ == "__main__":
    main()
