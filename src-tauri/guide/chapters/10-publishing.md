## Before you publish

**⋯ → Title page…** sets a **subtitle**, an **author**, an optional **cover picture** and **front matter**, such as a dedication or a copyright line written in Markdown. These start every printed copy and export.

**⋯ → Front and back matter…** adds the pages a published book usually has. Every one is optional, written in Markdown, and left out when empty:

| Page | Where it goes |
|---|---|
| **Copyright page** | after the title page. **Suggest copyright text** fills in a starting point with your name and the year, which you should change to fit your book |
| **Dedication** | after the copyright page, centred |
| **Epigraph** | a quotation, with its source on a new line, centred |
| **Author’s note** | after the contents, before the first chapter, under its own heading |
| **Acknowledgments** | after the last chapter |
| **About the author** | after the last chapter. A picture can go in it like in any chapter |

They are in print, the EPUB, the Word file and the exported Markdown, each on its own page, and the ones with headings are in the contents. Printing only some chapters leaves out the pages at the end. This guide has a copyright page and a dedication you can look at on the printed title pages.

On the copyright page, the dedication and the epigraph, each line stays on its own line, as verse needs. Elsewhere, lines without a blank line between them join into one paragraph.

## Print or save as a PDF

**Print / PDF** at the bottom of the sidebar asks which chapters to include. Leave it as `all`, or write a range by the numbers in the sidebar: `1-4`, `2-6`, `7-` (from 7 to the end), or several such as `1-3, 5, 8-10`. A **Front pages** choice adds the cover, title page and contents before the chapters. **Paper** chooses the page size (A4, US Letter, A5, B5, US Trade, Pocket). The margins are in inches (or write `20mm` or `2cm`): **top and bottom**, **inner** (by the binding) and **outer**. Page 1 is a right-hand page, so the inner margin is on its left, and on the left-hand pages it is on the right. Saved as a PDF file the pages alternate like that; in the system's print window every page gets the average of the two. The cover, title page and other front pages are sized to the page, and the cover, title page and other front pages are sized to that page. **Send to** saves a PDF file straight away (on Linux), or opens the system's print window, which can also print on paper or save a PDF. **Text options…** changes the font, the text size (10 to 14 pt) and the line spacing of the printed book; the usual ones are marked, and the font is by default the one you write in. Choose the paper in Lekhani's window, not in the system one, so that the pages are laid out for it.

The contents list has no page numbers.

## Export as…

| Button | You get |
|---|---|
| **Markdown** | one `.md` file, with the pictures copied into an `images` folder beside it |
| **EPUB** | an EPUB 3 e-book for e-readers, with cover, title page, contents, chapters, pictures and tables |
| **Word** | a `.docx` with real headings, a contents page, pictures, captions and tables, for editors and for anyone who lives in Word or LibreOffice |

In the Word file, the contents page is a field: when you open it, Word asks whether to update fields. Say yes to fill in the page numbers. Its pages are A4; change it in Word if you need Letter. WebP pictures cannot go into a Word file, and Lekhani tells you which.

**⋯ → Curly quotes** turns the straight quotes you typed into curly ones (“ ”, ‘ ’), `--` into a dash (–), `---` into a long dash (—) and `...` into an ellipsis (…), in the preview, print, EPUB and Word. It is off by default, it is a setting of the book, and your Markdown is never changed. Code is left alone.

Parts, scene breaks, figure numbers, links and captions all carry over. Your comments never do. Formulas are drawn in print and in the EPUB, but a Word file has them as the LaTeX text you typed, for you to set by hand.

## Check before you send

Open the result in the program that will show it: your e-reader app, Word, a PDF viewer. Each one has small habits of its own.
