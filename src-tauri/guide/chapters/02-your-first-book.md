## The start screen

When Lekhani opens with no book, it offers three things:

- **New book…** asks for a title, then for the place where its folder should go.
- **Open book…** opens a folder you made earlier.
- **User guide** opens this book.

After the first time, Lekhani opens the book you had last, so you can carry on where you stopped. To switch books, use **⋯ → Open book…** or **⋯ → New book…** in the sidebar.

## Making a book

Choose **New book…**, type a title, and pick a folder to keep the book in. Lekhani makes a new folder named after the title and fills it with the structure described below. It will not use a folder that already has things in it.

Then press **+ New chapter**, give it a title, and start typing. Nothing needs saving by hand: Lekhani saves as you write, and **Ctrl+S** saves at once if you like to be sure.

## Where your book lives

A book is simply a folder. This is what is inside:

![What Lekhani keeps in a book's folder. Gold is your book; grey is looked after by the app.](images/layout.png#w=90 "A book is a folder you can see")

Because chapters are plain Markdown files, you can open them in any text editor, keep the folder in a synced folder, put it under version control, or copy it to a memory stick. Lekhani notices when another program changes a file and shows the new text.

## Backups

Lekhani backs the book up as a zip file in its `backups` folder when you open it, every fifteen minutes while you write, and when you close it. Press **Back up** at the bottom of the sidebar to make one now. Backups are on the same drive as the book, so copy the book folder somewhere else now and then, in case the drive fails.

## Importing what you already have

If your chapters are already written as `.md`, `.markdown` or `.txt` files, choose **⋯ → Import chapters…** and pick them. Each becomes a chapter at the end of the book. A first line such as `# The Start` becomes its title.
