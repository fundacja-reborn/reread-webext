# re/read user guide

This guide describes re/read screen by screen: what each screen shows, what each button and setting does, and the details that the [README](../README.md) leaves out. The README has the short version and the install links; [PRIVACY.md](../PRIVACY.md) says what is stored and what leaves the device; [DEVELOPMENT.md](DEVELOPMENT.md) is for people who build the extension.

Names in bold are the names of buttons, rows and settings as the extension shows them in English.

**Contents:** [The offline reading list](#the-offline-reading-list) · [Books and other files](#books-and-other-files) · [The reader](#the-reader) · [Highlights and notes](#highlights-and-notes) · [Reading aloud](#reading-aloud) · [The bubble and the underlines](#the-bubble-and-the-underlines) · [Reading without a translation model](#reading-without-a-translation-model) · [The saved phrases page](#the-saved-phrases-page) · [The toolbar popup](#the-toolbar-popup) · [Backup and safety copies](#backup-and-safety-copies) · [The settings page](#the-settings-page) · [Firefox on Android](#firefox-on-android) · [Keyboard shortcuts](#keyboard-shortcuts)

## The offline reading list

The reading list opens from the toolbar popup, from the reader's menu, and from the right-click menu on any page (**re/read** → **Offline reading list**). It is split into **To read** and **Read**, with a search box and one row per saved article or book. Going back from a document returns to the place in the list where you were.

**Order.** The list starts with the document you opened or added last. The control at the left of the line over the rows changes the order: **Recently opened**, **In progress first** (the documents you have started and not finished, the one you read last at the top, then the rest), **Recently added**, **Oldest first**, **Title (A-Z)**, **Shortest first** and **Longest first**. The order you choose is used for both **To read** and **Read** and is kept until you change it. If you used the reading list before it had this order, a note over the list says once what stands first now, where the order is changed and where tags are added; closing the note means it is not shown again. In the two orders by length, a text whose words are not counted yet is placed after the counted ones.

**What is saved.** A saved article is stored in full on your device: it opens with no network, also when the original page has moved or disappeared. Pages opened in the reader are saved by default; the setting **Save pages you open to the offline reading list** turns that off, and a single page can then still be saved with **Save to reading list** in the reader. A page already in the list is never overwritten.

**Length.** Every row shows about how many minutes the text takes at your own reading speed, which you type once in the settings (**Reading speed** under **Reading view**; 200 words a minute until you do), so you can pick what to read next by its length. A book's row shows about how many hours the whole book takes. A row with saved pictures also shows their number and size, and a row you have started shows how much of it is read. Under the title in the reader the number of words is shown beside the time, together with how many of your saved phrases were found in the text.

**Mark as read, delete.** Both are shown under the last line of a document in the reader, and in the reader's menu. To delete from the list, press **Select**, tick the documents and press **Delete** in the bar over the rows; the button then asks **Sure?**, and the second press deletes them. Deleting a document removes everything stored for it (text, pictures, highlights and notes, reading position) from the database and from the reading list's safety copy. re/read remembers for twelve months that a document was deleted, so that a backup can take the deletion to your other device and the document does not come back with that device's next backup (see **Reading on two devices**). What is kept is a one-way code of the address (for a book, of its title and author) and the date of the deletion, not the address or the title. Saved phrases are not part of a document: a phrase you saved while reading an article stays in your vocabulary, with no record of where it came from.

**Title.** A saved article is named by the title the page gives itself, and some pages give only the name of the site; a book or a Markdown text is named by what its file says. Some sites change pages without loading them and keep the previous page's title in the page's data; when the page's only main heading and the browser tab's title agree with each other and not with that data, the reader names the article by its heading. When a page's title ends with the name of its own site after a separator (`A story | WIRED`), the name is left out, because the row shows the site on the line under the title; titles saved before this are not changed. **Change the title** in the reader's menu opens a window with the title in a field: type a new one and press **Save** or `Enter`. The new title is used everywhere: in the list, in search, on the Highlights page, in the browser tab and in the name of an exported file. Opening the same page in the reader again shows your title, and the page is not added to the list a second time. While your title is in place, the window shows the original title under the field, with a **Restore** button that brings it back; saving an empty field does the same. The backup keeps both titles. A book you renamed is still recognised by its original title when the same book comes back from a backup and when highlights are imported.

**Tags.** A tag is a name you put on a document to find it by later, for example `work` or `to read later`. The line **Tags:** under the title of an open document (press **add** on it, or the button beside the tags), or **Tags** in the reader's menu, opens a window with a field and, under it, a list of all your tags, each with a checkbox. The tags of the open document are first and ticked; the others follow, the ones that most of your documents have first. Tick a tag to put it on the document, and untick it to take it off. The list scrolls, so the window has the same height however many tags you have. Typing in the field narrows the list to the tags that hold the typed letters; ticking one of them puts it on the document, empties the field and shows it at the top of the list. To make a new tag, type its name and press `Enter` or a comma, or press **Create** at the end of the list: the field is then empty for the next name, and several names separated by commas can be pasted at once. On a keyboard, the down and up arrows move between the field and the rows. `Enter` adds the name you typed and nothing else, also when other tags begin with the same letters. Nothing is changed until you press **Save**, or `Enter` in the empty field; **Cancel**, the cross and `Escape` leave the document's tags as they were. A document's tags are shown on its row in the list after the other facts, each with `#` in front, and under the title of the open document, after the word **Tags:** and beside a button that opens the same window; over a document without tags that line reads **Tags: add**. A name can hold spaces and has at most 50 characters. Capital letters do not make a second tag: `AI` and `ai` are one tag. A tag exists as long as a document has it. Tags are part of a backup and of an exported selection; a document that a backup adds to the list comes with its tags, and a document that is already in the list keeps its own. While the box **Take what is newer in the copy too** is ticked, such a document takes the tags it has in a backup of everything when you changed them there later than here (see **Reading on two devices**).

**Filter by tags.** Once a document has a tag, the line over the rows has a **Tags** button. It opens a list of the tags that the documents of the open tab have, the ones on the most documents first, each with a checkbox and the number of documents that ticking it would leave in the reading list. Ticking a tag narrows the reading list at once, and the list of tags stays open for the next one. Several ticked tags leave the documents that have all of them; a tag that none of the remaining documents has is greyed. **No tags**, the last row, shows the documents without any tag. The list of tags scrolls, and when the tab has more than seven tags a **Find a tag** field over it narrows it to the tags that hold the typed letters; `Enter` there ticks the first of them. A tag that only documents of the other tab have is found too, greyed, with the number 0. A press outside the list of tags, `Escape` or the **Tags** button closes it. The chosen tags are also shown on a line over the rows, with the number of documents left; pressing one there takes it out of the filter, and **Clear the filter** takes out all of them. The filter stays when you switch between **To read** and **Read** and when you go back from a document; opening the reading list from the reader's menu or with the name **re/read** in the bar shows the whole list again. **Select all** ticks the documents that the filter left, and **Search in the texts too** searches the texts of those documents only.

**Tags on several documents.** In the selection (see **Select** below), **Tags** in the bar opens the same window for all ticked documents. The tags that all of them have are first and ticked. The tags that only some of them have follow, with a dash in the checkbox; such a tag stays as it is on each document until you press it: the first press puts it on all of them, the second takes it off all of them, the third leaves it as it was. **Save** changes only the documents whose tags are different afterwards.

**Rename or delete a tag.** At the end of the list of tags that the **Tags** button opens, **Rename or delete tags** opens a window with all your tags, each with the number of documents that have it, a pencil and a bin. The pencil turns the row into a field with the tag's name: type the new name and press **Save** or `Enter`, and the tag has the new name on every document that had it. If the new name is the name of another tag, the row says so before you press and the button reads **Join**: the two tags become one. A name that differs only in capital letters changes how the tag is spelled. The bin asks first: the row says how many documents will lose the tag, and **Sure?** stands where the bin was; the second press takes the tag off all of them. The documents themselves stay. Each change is written when you press **Save**, **Join** or **Sure?**, and this window does not take it back; before that press, **Cancel** or `Escape` leaves the tag as it was. With more than five tags, a **Find a tag** field narrows the rows to the tags that hold the typed letters. A tag chosen in the filter stays chosen under its new name. On a reading list where hundreds of documents have the tag, the change takes a moment, and the row counts the documents as they are written.

**Search across the list.** The search box searches titles, sites, your notes on documents and tags, and, with **Search in the texts too** ticked, the stored texts, with snippets. A word that begins with `#` searches tags only and has to be a tag's whole name: `#ai` finds the documents tagged `ai`, and not a title that holds those letters. `#` alone finds every document that has a tag. The box **Search in the texts too** is shown under the search box once you click or tap into it, and stays while a search is on screen; clicking a snippet opens the document at that place. A row found by its note shows the note under the title. The cross at the end of the search box clears the search and shows the whole list again. Going back from a document returns to the search results it was opened from; opening the reading list from the reader's menu or with the name **re/read** in the bar shows the whole list, with the search box empty.

**Notes in the list.** A row whose document has a note (see [A note on a whole document](#a-note-on-a-whole-document)) shows the note's first sentence under the title. When the note is longer, the arrow button beside it shows the whole note in the row, and a second press shows the first sentence again.

**Select.** The **Select** button is the icon of a ticked list at the right of the line over the rows. It ticks articles or books, for a backup of only those (see [Backup and safety copies](#backup-and-safety-copies)), for exporting each as a file of its own (see [Export a document](#export-a-document)), or for deleting them. **Select all** ticks every document of the tab that the search and the tag filter have left, on every page of the list, and says how many that is. **Export** in the bar leads to the export buttons under the list, and **Tags** puts tags on the ticked documents. On a narrow screen the bar has two lines: **Select all** and the cross on the first, **Export**, **Tags** and **Delete** on the second. `Escape` or the cross closes the selection.

### Pictures

Pictures are not saved by default; a saved article contains only text until you ask for them. **Download pictures** in the reader's menu, or **Download and show in the text** on the line under the article's title, stores an article's pictures with it, on one press, scaled down to screen size where that saves space. The pictures are downloaded from the addresses the article's pictures point at, once, without cookies or referrer (see [PRIVACY.md](../PRIVACY.md)). Once they are stored, the line under the title disappears and the menu row changes to **Remove pictures**, which deletes them again. The reading list shows how many pictures an article or a book keeps and how much space they take.

**Large, small or hidden.** The **Pictures** row of the Aa panel sets how stored pictures are shown in the text of every article and book on this device: **Large** (as wide as the text column, the default), **Small** or **Hidden**. With **Small**, no picture is taller than a quarter of the page; press a picture to see it over the whole window, and press the picture, press `Esc` or go back to close it. With **Hidden**, pictures are not shown in the text and their captions stay; the line under the title then shows how many pictures are hidden, with a **View** button that shows them one at a time (see below), and its button for an article whose pictures are not downloaded yet reads **Download without showing**. A caption of a hidden picture has a small picture icon in front of it: press the icon to see that picture over the whole window. The setting does not change what is stored: the pictures stay with the document in the reading list, in an exported file and in a backup.

**All pictures of a document.** **Pictures (9)** in the reader's menu shows the pictures of the open article or book one at a time over the whole window, so you can look through them without turning the pages of the text. The number is how many pictures the document keeps; a picture the text shows more than once is counted once. The view opens on a picture of the page you are reading, or, when that page has none, on the last picture before it. Under the picture are its caption, the chapter it is in (in a book with a table of contents), the count (**3 / 9**) and two buttons for the previous and the next picture. `PgDn` / `PgUp`, the arrow keys and `Space` also change the picture, and so does sliding a finger across it. **Show in the text** closes the view and moves the text to the place where the picture is; a notice then offers **Go back to where you were reading**. Pressing the picture, the ✕, `Esc` or going back closes the view, and the text is where you left it. With **Small**, pressing a picture in the text opens the same view on that picture. The view works with every setting of the **Pictures** row, **Hidden** included.

**The note about pictures.** While you have not chosen anything in the **Pictures** row, a text that shows pictures opens with a note at the top: it says that the pictures can be made small or hidden in the Aa panel, and that **Pictures (9)** in the menu shows them one at a time. The note is shown until you close it or choose in the **Pictures** row; closing it keeps the pictures as they are. It is never shown over the same text as the note about pages.

A caption is shown only where the article or book marks a text as the picture's caption. Many books do not: the words under a picture are then an ordinary paragraph, and **Show in the text** is the way to read them. In a book the pictures are read from the device one at a time, so the view needs the memory of one picture however many the book has.

### Private tabs in Firefox

In a private tab Firefox gives the extension's pages (reading list, reader, saved phrases) a separate database and deletes it when the private session ends. The pages fill it from the safety copies, so the reading list and the highlights show there as they are, but an article saved, a book imported, a highlight made or anything deleted in a private tab is gone with the session: the copies are read in private browsing and never written. Saved phrases are the one exception: they go through the extension's background, which is never private, and are kept. The pages show a notice about this at the top. Nothing is lost, because the database of your normal tabs is unchanged; open re/read from a normal tab again (Firefox shows a mask icon in private mode).

## Books and other files

### EPUB books

**Import** on the reading list takes an `.epub` file and adds the book to the list. The import takes the text and the pictures in the file: no publisher styling, no fonts, and no DRM; a protected book is not imported, and a message says why. Bold and italic text stays bold and italic, also where the book's stylesheet sets them and not the markup. Text the book's stylesheet hides, such as the string of characters a shop marks its copy with, is left out, as other reading apps leave it out. So is text the book sets in a size too small to read (2 pixels or less), which is another way a shop marks its copy. Links inside the book's text, its own contents page included, are not followed.

**A book imported again.** A file imported again is added as a new copy. When the list already holds one copy with the same title and author and the same text, a question appears under the import's message. **Replace the older copy** moves the older copy's highlights, notes, tags, title and reading position to the new copy and then deletes the older copy. **Keep both** leaves two copies in the list. Each highlight is placed where its words are in the new copy; one whose words cannot be found stays on the Highlights page, and the message says how many. The reading position is kept by the paragraph you were reading. The question is not asked when the two texts differ, as two translations of one work do, or when the list held two or more copies with that title and author before the import.

**Table of contents.** **Contents** in the reader's menu shows the table of contents saved in the book file (`nav.xhtml` in EPUB 3, `toc.ncx` in EPUB 2), the same one other reading apps show, read once at import. When the file has no table, or only a few rows, such as the cover and the title page, while the text has more chapter headings, the chapter headings found in the text are listed instead. A book that was already in the reading list keeps the table it has; to get the one from the file, import the file again. When a long book has neither a table in its file nor chapter headings, **Contents** lists places in the book instead: each row shows the first words found at that place and how far into the book it is, in percent. This list is made when the book is opened and is not stored.

**Reading a long book.** A long book is read as one text. By pages, turning the last page shown carries on with the book. Scrolled, scrolling on at the very end of the loaded text opens what follows, and scrolling back at its very beginning opens what came before, with `PgDn`/`PgUp`, the space bar, the arrow keys, the mouse wheel, a trackpad or a finger. The scrolling has to start at the end of the text: fast scrolling that only reaches the end opens nothing, and neither does a key held down. **Continue reading** under the text and **Earlier text** over it do the same with one press.

**Footnotes.** A footnote's text is stored with the book at import and opens in a small card next to its number; the page does not scroll anywhere. A footnote's number is raised above the line, also in a book whose publisher raises it with a stylesheet of its own. The number of a reference in an article from the web is raised the same way. A book imported before version 0.5.33 was stored without its notes. Where such a book lists its notes at the end, each closed by an arrow back to the text, and numbers them 1, 2, 3 through the whole book, the reader finds the note of each number in that list and opens it in the card. In any other book imported before 0.5.33 the numbers stay without notes, and importing the file again brings them.

**Pictures.** The pictures in the book file are kept with it and shown in the text, scaled down to screen size where that saves space, with no network involved. The list shows how many pictures a book keeps and how much space they take, and **Remove pictures** in the reader's menu deletes them.

### Markdown texts

**Import** on the reading list also takes a `.md` file: a note from re/notes or Obsidian, or a document exported from the reader's menu (below). It joins the list the way a book does: headings as the table of contents, footnotes as pop-up notes, links to the web kept, pictures kept only as the addresses written in the file (nothing is fetched for them). The first heading is the title; a front matter block's title, author and language are read too, and so are its tags, which become the document's tags: a list in brackets (`tags: [work, to read]`), names with commas between them, or one name a line after a dash. A tag you already have keeps your spelling of it. Raw HTML in the file goes through the same filter as any page. A file imported again is added as a new copy, and the question about replacing the older copy is asked as it is for a book.

### Export a document

Any saved article or imported book can be exported as a file of its own. **Export as EPUB** in the reader's menu writes a book file for e-readers and reading apps: the text as the reader shows it, the pictures kept with the document, the same table of contents the reader shows (an article's headings, a book's chapters), and a book's footnotes as pop-up notes. **Export as Markdown (.md)** writes a plain-text page with headings, lists, quotes and links (an article's pictures by their web addresses) for notes and other apps. The file of a document that has tags starts with a front matter block that lists them, the form notes apps read tags from; the file of a document with no tags has no such block. The same two buttons are inside the reading list's selection, one file per ticked document. While a file is written, the line under the pressed row of the menu reads **Exporting...** with the percent done; a long book takes a while on a phone or an e-reader. The file is named after the title and written from the stored copy on this device; nothing is fetched for it. An exported `.md` file imports back the same way (see [Markdown texts](#markdown-texts)), with its tags, so a document can be exported and imported again without loss.

## The reader

### Opening a page in the reader

The reader shows a page as a clean article in the extension's own tab. It opens from the right-click menu (**re/read** → **Open in reading view**), from the page icon in the translation bubble, with `Alt`+`Shift`+`R`, or from the toolbar popup. Translation, saving and underlining work in the reader as on any page.

Some pages hold their text twice, once laid out for a narrow window and once for a wide one, and display one of the two. The reader shows such a text once: it keeps the copy the page was displaying when the reader was opened.

Under the title the reader shows the author, and the site the article came from with an arrow beside it that opens the original page in a new tab. The next line gives the length of the text: its words, and about how many minutes they take at your own reading speed, which you type once in the settings (200 words a minute until you do), together with how many of your saved phrases were found in the text. A book's line shows how many words the whole book holds and about how many hours it takes. An article whose pictures are not stored yet has one more line, with how many pictures it has and a **Download and show in the text** button.

### The reader's menu

The ⋮ button in the reader's bar opens the menu:

- **Contents**: the table of contents (an article's headings, a book's chapters). It is a panel at the left side of the window, as tall as the window, so a long table of contents is easy to scroll; on a wide window the text stays visible next to it.
- **Search in text**: search inside the open document (see [Search](#search)).
- **Pictures (9)**, for a document that keeps pictures: its pictures one at a time over the whole window (see [Pictures](#pictures)).
- **Highlights**: the highlights of this document (see [Highlights and notes](#highlights-and-notes)).
- **Mark as read** and **Delete from the reading list**, for a document that is in the reading list: the same two buttons that are under the last line, so they are available anywhere in a long article or book. After the first press **Delete from the reading list** changes to **Sure?**, and the second press deletes the document.
- **Download pictures**, which changes to **Remove pictures** once the pictures are stored (see [Pictures](#pictures)).
- **Export as EPUB** and **Export as Markdown (.md)** (see [Export a document](#export-a-document)).
- **Add a note to this document**, which reads **Edit this document's note** once a note is written (see [A note on a whole document](#a-note-on-a-whole-document)).
- **Change the title**, for a document that is in the reading list (see **Title** under [The offline reading list](#the-offline-reading-list)).
- **Tags**, for a document that is in the reading list (see **Tags** under [The offline reading list](#the-offline-reading-list)).
- **Full screen** (below).
- **Saved phrases**, **Offline reading list** and **Settings**: the extension's other pages.
- **Open the original**: the page the article came from, in a new tab.

### Full screen

**Full screen** in the reader's menu gives the article the whole screen: the browser hides its own bars until you press Back or `Esc`. The row reads **Exit full screen** meanwhile and does the same. A browser accepts the request only from a press, never from a page on its own, so after the browser reopens the reader's tab the row has to be pressed again.

Where the bar has room for it (a desktop, a tablet or an e-reader; a phone held upright usually does not), the bar of every page (the reader in each of its views, the saved phrases, the settings) also carries a full-screen button next to the menu: one press asks for the whole screen, and the same button, or Back, or `Esc` on a desktop, leaves it. The bar itself stays where it is, pinned to the top of every page; the small tab at the edge of the reader's bar is what hides that bar.

The name **re/read** at the start of the bar opens the offline reading list from every page; on the list itself it scrolls back to the top. The settings page shows the name only in a wide window. The settings are in the menu.

The settings and the saved phrases opened from the reader's own menu keep the full screen: they are shown inside the reader's own page, so nothing is reloaded and the browser's bars stay hidden. Back, the back gesture or the arrow in their bar brings the reading back exactly where it was. Opened any other way (from the toolbar popup, from the bubble on a web page, or from the browser's own add-ons manager) they are pages of their own.

On Android see also [Full screen on a phone](#full-screen-on-a-phone).

### Appearance: the Aa panel

The **Aa** button in the reader's bar opens the appearance panel:

- **Theme**: light, sepia, dark and e-ink. The e-ink theme is black on white in the greys an e-ink screen can show, with stronger highlighter colours and nothing animated.
- **Layout**: **Pages** or **Scroll** (see [Pages and scroll](#pages-and-scroll)).
- **Type**: serif or sans, or any font installed on the device, typed by name in the settings (**Custom font** under **Reading view**) and offered here as **Custom**.
- **Size**, **Width** and **Line spacing** of the text.
- **Alignment**: left-aligned or justified lines.
- **Hyphenation**: the browser's own, in the language the page or book declares. Which languages it covers depends on the browser and the system, a page that declares no language is not hyphenated, and nothing is downloaded for it (see [PRIVACY.md](../PRIVACY.md), "Hyphenation").
- **Paragraphs**: set apart by a blank line, by an indented first line as in a book, or by both.
- **Pictures**: large, small or hidden (see [Pictures](#pictures)).
- **Links**: active, or shown as plain text, so that a book is shown without blue links.
- **Highlighter**: the colour the highlighter marks with.
- **Language pair**: the pair the bubble translates with and saves phrases under. It is the same setting as in the toolbar popup and on the settings page, and it changes for every page at once. The row lists the pairs whose translation model is on the device (with translation switched off, the pairs of your dictionaries), and it is shown only when a pair is chosen and there is more than one to choose from.
- **Underline**: three thicknesses for the dotted underline of saved phrases.
- **Voice** and its speed, for reading aloud.

The panel shows the rows that change the page you are on. Over a document it shows all of them. On the reading list it shows **Theme**, **Type** and **Size**; on the Highlights page it also shows **Underline**, **Voice** and its speed.

A small tab at the edge of the reader's bar hides the bar; the tab stays at the window's edge, and pressing it again brings the bar back.

### Pages and scroll

The **Layout** row of the Aa panel chooses between **Pages** and **Scroll**. **Pages** is the default: the first time a text is opened, a note at the top says that it is divided into pages and has a **Scroll** button for going back to scrolling; the note is shown until you press that button, close the note, or choose a layout in the Aa panel.

Read by pages, the text moves only by whole pages, each beginning and ending with a whole line. A finger, the arrow keys, `PgDn`/`PgUp`, `Home`/`End` and the mouse wheel turn it; a finger or a wheel cannot scroll it part-way. With **Scroll**, the text is one long column; `PgDn`/`PgUp` and the space bar move it by a screenful with the last line kept on top, whole lines under the bar.

**Turning pages by touch.** What a finger does is chosen in the settings, under **Pages layout**: **Turning pages by touch** offers a tap on the left or right third of the page, sliding a finger sideways, or nothing at all. Until you choose, it is a slide by default on a narrow screen, where the hand holding the device rests on the glass and only a gesture that moves is safe from it, and a tap on a wide one, where nothing rests on the screen. A slide left shows the next page; on a phone it must not begin at the very edge of the screen, which the system keeps for its own back gesture. Sliding a finger up shows the next page too, and down the previous one (the movement a hand makes to scroll), with either of the two touch settings; a mouse that moves with its button down is selecting text and never turns a page. A tap turns a page only when it is short, still and away from the edges of the screen, so that a thumb holding a phone turns nothing; a pen never turns a page.

**The page footer.** A page count is shown at the foot of the window (**Show the page footer with reading progress** under **Pages layout** in the settings, on by default); switched off, the count is shown in the reader's bar next to re/read on a wide screen, and it is read by screen readers either way. When the text has a table of contents, a small **Contents** button is shown at the other end of the same line, under the first letters of the text; it opens the same panel as **Contents** in the reader's menu. In a long book the count is how much of the whole book you have read, in whole percent, the same number the book's row in the reading list shows, because only the pages of the text around you are laid out, and a page number of the whole book could not be given.

**Bars at the foot of the page.** When the read-aloud or highlighter bar is at the foot, or the page footer is switched on, the page being read keeps its first line and only its last lines go behind the bar. With the highlighter switched on, a tap on the text makes or changes a highlight, so the highlighter's toolbar carries two arrows for turning the page: the lines the toolbar covers move to the page after it, and the arrows turn to it.

**Selections and the bubble.** Read by pages, a highlight or a selection dragged past the last line to the foot of the page turns it after a moment and goes on onto the next page (a line appears on the page's edge while the turn is waiting; the same works upward at the head). Selecting words on the first or the last line turns nothing: the page turns only for a finger that has left the line and moved on toward the edge. The page keys and the mouse wheel turn pages without closing a selection being dragged or a highlight being edited. While the translation bubble is open, the mouse wheel over the bubble scrolls its dictionary list, and so do the keys after a click into the list; over the text, the wheel, the keys and a finger sliding on the page close the bubble and turn the page (a tap on the text only closes it).

**Page turn effect**, in the same section of the settings, shows that the page has turned, which is easy to miss when you are reading the middle of one. Three values, and the reader picks: a smooth slide, which is the default; a dark flash of the text area, for e-ink screens (barely visible on the panel it is meant for, where it also helps clear ghosting, and a distinct dark flash on an ordinary one); or nothing at all. Nothing happens when your system asks for less motion, and nothing when the page is turned by reading aloud or by dragging a selection to the edge of the page. The effect was made for e-ink screens, where a page turn is one clean refresh, and it is independent of the theme.

### Reading position

Every saved document reopens where you stopped, with the same line at the top of the text. In the Pages layout the page opens with that line again, also after the window or the text size has changed.

### Search

**Search in text** in the reader's menu searches inside the open document: articles, whole books, live pages too. In a book the results are grouped by chapter. The reading list has its own search across every saved document (see [The offline reading list](#the-offline-reading-list)).

## Highlights and notes

**Making a highlight.** The highlighter in the reader marks a passage of the text. Highlights snap to whole words, can span paragraphs, come in a choice of colours and are stored with the saved copy of the document. A highlight does not start or end on a footnote's number: drawn up to the full stop before the number, it ends at the full stop. The same holds for the number of a reference in an article from the web. Tap a highlight and drag either of its two pins to make it shorter or longer, word by word. The highlighter's toolbar at the foot of the page has **Copy**, **Note**, the four colours, **Delete**, and two arrows that turn the page.

**The Highlights page** lists every mark with its note, and a highlight from a book with the title of its chapter (the search inside a book groups its results by chapter the same way). Each row can be read aloud, copied, opened in its document or deleted. **Export as notes (.md)** writes the highlights as a Markdown file of quotes and notes for your own notes; that file cannot be imported as highlights.

**A highlight whose text has moved** (a paragraph added above it, a book imported again) is found by its quote and shown at the right place. When the quoted text itself has changed, a message says so instead of the wrong words being marked.

**Highlights in the backup.** The highlights are included in the backup of everything (see [Backup and safety copies](#backup-and-safety-copies)), for books too: a book can be deleted and imported again from the same `.epub` file without losing its highlights (nothing already there is changed or removed, unless you tick the box **Take what is newer in the copy too**, described under **Reading on two devices**). When the backup's highlights are imported into a book that is already in the list, each one is placed where its words are in the book as it is now, wherever in the book that is; a highlight whose words cannot be found exactly once stays on the Highlights page, and the import report says how many.

**A highlight without its article.** A highlight whose article is no longer in the reading list is kept: you can open the original page, delete the highlight, or delete all highlights of that page.

### A note on a whole document

A note can also be written on a whole document, not only on a highlight. **Add a note to this document** in the reader's menu opens the same note window over the document's title, and the row reads **Edit this document's note** once one is written. The note is shown under the title in the reader, with a button beside it that opens it for editing; over a document without a note that line reads **Note: add**, and **add** opens the same note window. The note is also shown under the document's row in the reading list (its first sentence, with the rest one press away), and on that document's Highlights page. It goes into the exported Markdown file under the document's title, is included in the backup with the highlights (a document that already has a note keeps it, unless the box **Take what is newer in the copy too** is ticked and you changed the note later on the other device), and stays when the same page is saved again.

## Reading aloud

A whole article or book can be read aloud in the reader, with **Read aloud** in the reader's bar, and a phrase from the bubble, with its **Read aloud** button. In the reader the word being spoken is highlighted as it is read, and the read-aloud bar has pause and resume, sentence skip and speed control; the keys are listed under [Keyboard shortcuts](#keyboard-shortcuts). A long book is read aloud without a break: after the last sentence of the loaded text, the text that follows is opened and reading aloud continues, until you pause or stop it or the book ends. A footnote's number in the text is not read aloud. Neither is the number of a reference in an article from the web, such as the [12] an encyclopedia puts after a sentence. The rows of the saved phrases page and of the Highlights page can be read aloud as well.

Only the device's offline voices are used: the online voices some browsers add (Chrome's "Google ..." voices, for example) are never listed and never used, and when the device has no offline voice for a language, nothing is read aloud and a message says so. With the translation model off, dictionary meanings are read aloud in the voice of their language.

The **Reading aloud** section of the settings has a voice for each language (**Voice for reading aloud**) and the **Voice speed**. Its switch **Show the read-aloud buttons** turns reading aloud off altogether when unticked: no speaker in the bubble, no **Read aloud** button in the reader, none in the lists. The voice and the speed you chose are remembered and apply again when you turn it back on.

## The bubble and the underlines

### Translation on selection

Select a word or phrase on a web page, or in the reader, and a bubble under the selection shows its translation. The translation engine (Bergamot, the technology behind Firefox's built-in page translation) is included in the extension and runs on your device, so translation works with no network, in airplane mode too. `Esc` closes the bubble.

**Before a language pair is chosen.** A new installation has no translation model and no dictionary, and it translates nothing. Until a language pair is chosen, selecting text on a web page shows a bubble with two buttons: one opens the page in the reader, the other opens the offline reading list. The bubble says nothing about models or dictionaries; what translation needs is said in the reader, when you select a word there. The first model or the first dictionary you install chooses the pair, and from then on web pages show the translation bubble and the underlines (on a phone they stay in reader-only mode, see [Firefox on Android](#firefox-on-android)). On a desktop, when the pair is chosen while the reader is open, a note under the reader's bar tells you about this change once. Its button, **Only in the reader**, turns on the setting **Show the underlines and the bubble only in the reader**, so that web pages keep the bubble with two buttons; the note also names where that setting is, for later. Closing the note changes nothing. If you only want the reading list and the reader, there is nothing to set up.

Translation models are downloaded once, in the **Languages** section of the settings page, or added from your own files, and stored on the device. About a hundred language pairs are available. An installed pair shows an **Update** button when Mozilla publishes a new build.

**Downloading a pair from the reader.** When you select text in the reader and no translation model is installed for it, the bubble shows one language pair and the size of its model, with a **Download** button beside **Open settings**. It also says what the download is for: after it, translation works offline, on this device. With no language pair chosen, the pair is from the language of the text into the first of your browser's languages that a model exists for. With a pair chosen, it is that pair. **Download** downloads the model and, when the catalogue has a dictionary for the same pair and the device has none, that dictionary too. The progress is shown in the bubble, with **Cancel** above it. When you close the bubble, the progress moves to a note under the reader's bar, with a **Cancel** button, and you can go on reading. When the model is stored, the pair is chosen if none was. When the dictionary is stored too, a bubble left open shows the translation with the dictionary's entries. A model download that fails or is cancelled says so in the same place, and the bubble shows **Download** again. A dictionary that fails does not undo the model: the bubble shows the translation, and a note under the reader's bar gives the reason. The model is verified like every model downloaded on the settings page. Nothing is offered for a text in your browser's first language, for a text whose language is not known, or when no model exists for the pair: the bubble then shows **Open settings** only, as before.

The bubble has buttons to save the phrase, hear it, copy it, edit its meaning and mark it **Learned**, and a page icon that opens the page you are reading in the reader. The setting **Show the action buttons in the translation bubble only after a click** keeps the bubble to the translation until you click it.

### Dictionary entries under the translation

A translation model has to pick one meaning; a dictionary lists them all. Installed StarDict dictionaries (a catalogue of more than four hundred WikDict pairs installable with one click, or your own files; see [Dictionaries](#dictionaries) under the settings page) show their entries in the bubble under the translation. Clicking a line attaches that meaning to the saved phrase.

The setting **Show the sentence and dictionary entries right away** decides whether the entries and the translated sentence are shown at once or only after a press on **More**. The bubble over a phrase you saved earlier shows only the saved translation; its sentence and dictionary entries appear after a press on **More**. In the reader the sentence is shown without the numbers of footnotes and references that stand in it. With several dictionaries installed, the bubble shows their entries in the order the settings page lists them; two arrows on each dictionary's row there change that order.

Dictionaries are matched by the language of their headwords, not by the language pair. A monolingual dictionary (English-English, for example) added from files or from a link is therefore shown next to the bilingual ones.

A translation model often gets a single word wrong, and a dictionary is the better answer to one. So when you select a word or two and no dictionary entry is shown under the translation, a line in the bubble says why, one of two things: no dictionary for the language is installed yet (the word "settings" in that line opens the settings at the dictionaries), or the installed ones do not know the word (with a link to the list of dictionary sources, its address shown on the link).

### The language check before the model

The model translates only from the pair's language, and a page in your own language can hand it the wrong one: a Polish word on a Polish page, under English → Polish, comes back as nonsense. So before the model is asked, the extension checks which language the selection is in, on the device. The browser's own language detector reads the sentence around the selection (Firefox and Chromium build one in; it needs no permission and no network; see [PRIVACY.md](../PRIVACY.md), "Language detection"). The dictionaries are then asked in the language it found, or, when it is not sure, in the pair's language first and in the language the page declares second.

When the sentence reads as your own language, or when a dictionary of another language knows the selected word while the pair's dictionaries do not, the model is not asked at all. The bubble shows that language's dictionary entries instead, or says that no dictionary for it is installed yet, or that none of yours knows the word. It also says where **Save** would file the phrase, reads it aloud in that language, and stores nothing by itself. The detector's verdict counts only when it names the pair's target language or the language the page declares; a page in some third language still gets the model's answer, and a single word with no sentence around it is left to the dictionaries.

### A text in another language

When the language of a book or an article is not the language the chosen pair translates from, and the device has a pair that translates from it, a note under the reader's bar says both and offers that pair by name: one press switches to it. The note is shown wherever in the text the reading stands, not only at its beginning. Nothing is switched without that press.

Your answer is kept with the saved article or the book, on this device. After you press the switch, that pair is the document's own: when you open the document again under another pair, the reader switches to it without asking and shows a note under the bar, with a **Switch back to** button that names the pair chosen before. Pressing that button switches back, and the document's pair is not offered over it again. Closing the note with the offer keeps the chosen pair, and the same pair is not offered over that document again; a pair that was not offered then (after you install another model for the text's language, for example) is offered once. A pair chosen in the **Language pair** row of the Aa panel over a document that has its own pair, from the same language, becomes that document's pair. A pair changed by hand while a document is open is not switched back until the document is opened again. For a page read without being kept in the reading list, the answer is kept until the reader page is loaded anew. The answer is not written to export or backup files.

The language is the one the book or the page declares. For a text that declares none (a Markdown file, for example) the browser's own language detector reads one paragraph of it, on the device (see [PRIVACY.md](../PRIVACY.md), "Language detection").

A book whose language is not the pair's also says so in a line at its beginning, with a link to the settings; after the note is closed, that line offers the pair too. The **Language pair** row of the Aa panel changes the pair at any time (see [Appearance: the Aa panel](#appearance-the-aa-panel)).

### Saving a phrase, and the sentence with it

**Save** in the bubble keeps the phrase with its meaning: the translation, a dictionary line you clicked, or a meaning you typed after **Edit**. From then on the phrase is underlined on every page where it appears.

The setting **Save the sentence with the phrase** (off until you turn it on) saves, with every phrase you save from the bubble, the sentence around it: the sentence as the page shows it, never its translation. It is shown under the phrase on the saved phrases page, folded to one line, and it is what makes a sentence card in Anki (see [TSV import and export](#tsv-import-and-export)). Only the first sentence is kept: saving the phrase again changes the meanings, not the sentence. For a phrase saved without a sentence (before you turned the setting on, from the **Add a phrase** field, or from a two-column file) the sentence around it is saved the next time you open its bubble on a page. The sentence is stored with the phrase, not with the article: deleting the article does not delete it. The bubble over a saved phrase does not show the stored sentence, because while you read, the sentence on the page is the one you need.

### Underlines

A saved phrase is underlined on every page where it appears; click the underline to see your meaning again. The underline is dotted and thin on purpose, so that it does not distract while you read; the reader's **Aa** panel offers three thicknesses for screens on which the thinnest one is hard to see.

Matching is exact by default: saving `read` underlines `read`. The setting **Underline other forms of saved words** extends it to `reads` and `reading`: the forms your installed dictionary confirms, English only for now. The bubble over such a form shows what you saved and names the saved word.

The setting **Show the underlines and the bubble only in the reader** keeps ordinary pages free of underlines and of the translation bubble. Selecting text on an ordinary page then shows a small bubble with two buttons instead: open the page in the reader, and go to the reading list. On a phone this is the default (see [Firefox on Android](#firefox-on-android)).

### Learned

**Learned**, in the bubble or on the saved phrases page, takes the phrase off every page in one click: its underline goes, and the phrase moves to the **Learned** list on the saved phrases page, with its meanings, sentence and counts kept. A vocabulary file from another device cannot bring it back to the pages, and **Back to learning** on that list can. A backup of everything from another device of yours brings it back only when you put the phrase back to learning there later than you marked it as learned here, and only while the box **Take what is newer in the copy too** is ticked (see **Reading on two devices**). Deleting a phrase for good is a separate act on the Learned list (see [The saved phrases page](#the-saved-phrases-page)).

## Reading without a translation model

re/read also works without machine translation. If you read in your own language, or with dictionaries instead of a translation model, one switch in the settings, **Use without a translation model**, turns the model off. The reader, the offline reading list, the highlighter, reading aloud and search all keep working.

Dictionaries and saved phrases keep working too. With a language pair chosen (the first dictionary you install sets it), selecting a word shows its dictionary meanings: looked up in the pair's language first, and then in the language the page declares when your dictionaries for the pair do not know the word. So an English word on a site whose interface is in Polish is read with your English dictionaries, and a Polish word on a Polish page still finds your Polish ones. The meanings are shown in the same rows as on the saved phrases page: one folding block per dictionary, a checkbox per meaning. Ticking one saves the phrase (under the pair) at once, unticking takes the meaning back, and **Edit** in the bubble lets you type your own meaning, for a longer phrase for example. When there is nothing to show, a one-line message in the bubble says why: a partial word was selected, the word is not in your dictionaries (with a link to the list of dictionary sources), or no dictionary for that language is installed; the word "settings" in that line opens the settings at the dictionaries. Saved phrases stay underlined wherever you read, on ordinary pages as well, unless the **Show the underlines and the bubble only in the reader** switch keeps them to the reading view. A monolingual dictionary works the same way, and meanings can be read aloud in that language's voice. Nothing is deleted: saved phrases and models stay on the device and come back as soon as you switch the model on again.

A sub-option under that switch, **Do not show the bubble when selecting text**, is for people who select text to keep their place while reading. On ordinary pages nothing appears when you select text (the reader opens from the right-click menu, the toolbar button or with `Alt`+`Shift`+`R`), and in the reader a selection only highlights the text: no bubble appears, a tap or `Esc` removes the selection, and `Ctrl`+`C` copies it.

## The saved phrases page

The saved phrases page opens from the toolbar popup, from the reader's menu and from the settings. It shows all your phrases for the chosen language pair on two lists, **To learn** and **Learned**, with filtering, pagination, editing and **Learned** per row.

**Counts.** Beside a phrase are two counts, a magnifier and a book: how many times you checked it (opened its bubble), and how many times it occurred in the texts you finished in the reader (a book's text as you read on past it, an article you marked as read). The list can be ordered by either count, newest first, or alphabetically.

**The Learned list.** A phrase on the Learned list can go **Back to learning**, or be deleted for good: one phrase after a second press, or every learned phrase at once. This is the only way to delete a phrase, and a backup can take the deletion to your other device (see **Reading on two devices**).

**The sentence.** When the setting **Save the sentence with the phrase** is on, the sentence a phrase was saved in is shown under the phrase, folded to one line (see [Saving a phrase, and the sentence with it](#saving-a-phrase-and-the-sentence-with-it)).

### Add a phrase

**Add a phrase** takes a word or phrase you type and shows your dictionaries' entries for it. A tick on a meaning saves the phrase with that meaning, an untick takes it back, **Your own** at the end takes a meaning you write yourself, and **Show in list** brings the saved phrase's row into view. The translation model is not asked here on purpose: a word on its own has no sentence around it, and without a sentence the model is at its least reliable. The toolbar popup has the same look-up field, but it only reads; its button **Save on the phrases page** brings you here with the word already looked up.

### TSV import and export

**Export** writes your vocabulary as a two-column TSV file, to move it to Anki or between devices; **Import** reads such a file, and importing the same file twice never duplicates a phrase. In the file's meaning cell a semicolon followed by a space separates meanings, and a semicolon without a space stays inside its meaning. When you type several meanings of your own at once (in the page's field or in the edit box), a semicolon separates them; a dictionary's own line with a semicolon in it stays one meaning until you edit that line.

A second button, **Export for Anki**, writes a three-column file: phrase, meanings, and the sentence the phrase was saved in (empty when none was kept), for Anki's sentence cards. Either file can be imported back; the three-column one includes the sentences, and for a phrase already saved the file's sentence is added only when the phrase has none of its own.

Phrases marked Learned are in neither file, and importing a file never changes whether a phrase is learned; only the backup of everything (see [Backup and safety copies](#backup-and-safety-copies)) carries the Learned list.

The same TSV format is written by the [offlinetranslate-koplugin](https://github.com/fundacja-reborn/offlinetranslate-koplugin) for KOReader, so vocabulary collected on an e-reader can be imported here, and the other way round.

## The toolbar popup

The popup opens from the re/read button in the browser's toolbar; on Firefox for Android, from the ⋮ menu, under **Extensions**. It holds:

- a per-site off switch for the site you are on (a site can also be added by its address in the settings, under **Switched-off sites**),
- the language pair,
- a field to look up a word in your dictionaries (the popup only reads; its button **Save on the phrases page** takes you to the saved phrases page with the word already looked up),
- the reader for the current page, the offline reading list, the saved phrases page and the settings.

The extension's own pages (reader, reading list, highlights, saved phrases, settings) share one tab instead of opening a new one each time.

## Backup and safety copies

**Safety copies.** Your saved phrases, your highlights with their notes and the reading list keep a second copy in the extension's own storage (`storage.local`), apart from the database. The copies are written again at every change. If the browser ever clears the databases, they are restored from the copies automatically. The copy of the reading list doubles the space the list takes, so the setting **Back up the reading list** under **Data and copies** turns that one off; the copies of the phrases and the highlights are always made. The same section shows a table of the copies: what each holds and when it was last updated.

**Backup of everything.** **Export** on the reading list writes one file with everything re/read keeps, named `reread-backup` with the date of the day, for example `reread-backup-2026-11-29.zip` (and with your name for the device after the date, when you have given one, see [Data and copies](#data-and-copies)): the reading list with its highlights and reading positions (and its pictures when you tick **Export with pictures**), every saved phrase of every language pair with its sentence and counts, every document's highlights, books' too, and the settings. Models and dictionaries are not in it; they can be downloaded again. **Import** reads that file back part by part, adding what is missing and never overwriting what is here: an article already saved is not replaced, a saved phrase's meanings are not changed and only a missing sentence or a higher count is added, a highlight already here is left out, and the settings are restored only when the box **Restore the settings too** is ticked. That box starts ticked only when this device holds no articles, books, phrases or highlights yet (a new installation); on a device that has any, it starts unticked, so that a backup from another device does not change this device's theme, layout, text size and voices unless you ask for it. The file's name is not read at import, so a backup can be renamed, and a file written before the date was added to the name imports as before. The older files (the list's `.json` or `.zip`, the highlights' `.json`) still import.

**Reading on two devices.** A backup can carry your reading from one of your devices to another: import it there, and the documents that are new come with their highlights, their reading positions and their read marks. For what is already on both devices, the import frame shows the box **Take what is newer in the copy too** when the backup has something newer for it, and the box is already ticked. The lines above the box say what the file would change and in how many documents. With the box ticked, a document that is on both devices takes from the file the place you stopped at, when it was left later than the one here. Its read mark, its tags and its title follow the file when you changed them there later than here: a document you marked as unread again there becomes unread here, a tag you took off there comes off here, and a title you changed there is changed here. If you changed the same thing on both devices, the later change stays and the earlier one is lost; for tags this is the document's whole set of tags. The dates are taken from the clocks of your devices. A change made in an older version of re/read has no date, and for it the earlier rule holds: a read mark in the file is put on a document that is unread here and is never taken off, the tags the document has in the file are added to the ones it has here, and a title you changed there is taken where you did not change it here. A saved phrase that is on both devices follows the same rule. A phrase marked as learned in the file is marked as learned here as well, so its underline goes from the pages on this device too. A phrase you put back to learning there, later than you marked it as learned here, is underlined here again. A phrase whose meanings or spelling you saved there later than here takes them from the file. A backup from an older version of re/read has no dates for phrases: it can mark a phrase as learned, it never brings a learned phrase back to the pages, and it never changes meanings. A highlight that is on both devices takes the colour you changed there later than here, and the note you changed there later than here, each on its own. The note on a whole document follows the file when you changed it there later than here, also when you deleted it there. A highlight or a note changed in an older version of re/read has no date and stays as it is here. Untick the box to leave everything here as it is. The place is taken only when the document's text is the same on both devices: an article that came from one device to the other in a backup, or a book imported from the same file by the same version of re/read. Otherwise the place here stays, and the import report says for how many documents. Books do not have to be in the backup for this: the backup of everything always says where you stopped in each book, which tags the book has and what you named it. Nothing else in a document already here changes. A document you deleted on the other device is deleted here too, and the frame names it first: up to ten titles, and a count of the rest. It stays here if you did anything in it here after that deletion: read on in it, made or changed a highlight, or changed its title, its tags or its read mark. A document you deleted here is not brought back by the file, unless you saved or imported it on the other device again after that; the frame says how many documents are left out, and with the box unticked they are added again. A single highlight follows the same rule: one you deleted on the other device is deleted here, and one you deleted here is not brought back. The frame shows the first words of each highlight it would delete. A highlight stays here if you changed its colour or its note here after the deletion there. A highlight you made longer or shorter there takes its new length here. A saved phrase you deleted for good from the **Learned** list follows the same rule: it is deleted on the other device too, unless you saved it again or changed it there after that, and it does not come back from a backup. The frame names each phrase it would delete. Deletions are remembered for twelve months. A document deleted in an older version of re/read or in a private window is not remembered as deleted, so the next backup from the other device brings it back. The box is not shown for a selection.

**The backup file is not encrypted.** It is an ordinary `.zip` file: anyone who can open it can read your reading list, your saved phrases, your highlights and your notes. The same is true of the selection's file and of every other file re/read exports (TSV, Markdown, EPUB). re/read does not send these files anywhere; where a file goes after the export is your decision. (The copy in your cloud, described next, is a separate thing, and it is encrypted.) To move a backup to another device so that nobody else can read it, send it directly from one device to the other (for example with LocalSend or Syncthing), or keep it on a drive that encrypts files on your device before they are uploaded (for example Proton Drive, or a Cryptomator vault on any drive).

**Books in the backup.** Books go into the backup only when you tick **Export with books**: their text and pictures, with the reading positions, and a book already in the list is never replaced. Otherwise a book's backup is its `.epub` file, and its highlights come back from the backup imported after the book.

**While a backup is imported.** After you pick the file, a line under the buttons says it is being read; a large file takes a few seconds on a slow device. After you press **Import** in the frame that lists the file's contents, the button reads **Importing...** and takes no more presses, and a progress bar under it shows how far the import is, with a line naming the part being written and its count (articles, pictures, books, saved phrases, highlights). A large backup can take several minutes on a phone or an e-reader. The import cannot be stopped half way, so **Cancel** is not shown during that time; keep the page open until the report appears in place of the frame. If the page is closed earlier, what was written stays, and importing the same file again adds the rest; the pictures of an article written before the page was closed are the one thing that does not come back this way.

**While a backup is exported.** After you press **Export**, the button reads **Exporting...** and takes no more presses, and a progress bar under the buttons shows how far the file is, with a line naming the part being written and its count (saved phrases, pictures, articles, books). The backup of a large library can take a minute or more on a phone or an e-reader. Keep the page open until the line under the buttons says what went into the file; if the page is closed earlier, no file is written and nothing is changed. The selection's file shows the same bar, and so do the selection's **Export as EPUB** and **Export as Markdown** buttons, with a line saying which of the ticked documents is being written.

**A selection.** Press **Select**, tick some articles or books and export only those: a `reread-selection.zip` of the same kind, cut to what you ticked, for sharing. A ticked book goes with its pictures, a ticked article's pictures when you tick the box.

**What the list tells you.** After every export a line under the button says what went into which file, and its size. Another line under the buttons says when the backup was last written and how much more is here since (or, before any backup, what is here to lose): in grey, and in the text's own colour once a month has passed with something new. The same date is shown in the backup table in the settings.

**Other files.** Vocabulary alone is exported as TSV from the saved phrases page (see [TSV import and export](#tsv-import-and-export)), and a single article or book as an EPUB or Markdown file from the reader's menu or the selection (see [Export a document](#export-a-document)). Uninstalling re/read deletes all of its data, the copies with it, so export a backup first.

## A copy in your cloud

This is optional. re/read can keep an encrypted copy of your library on a server of your own that speaks WebDAV, for example Nextcloud, and your other devices can take from it what they do not have. It connects only to that server, and only when you press a button: nothing is sent or downloaded on its own. The copy is encrypted on your device before it is sent, and the key is not sent anywhere (end-to-end encryption). Without the key nobody can read the copy, not even someone with access to the server. What the server can still see is listed below.

**Setting it up.** In the settings, under **Data and copies**, find **Copy in your cloud** and press **Set up**. Enter four things and press **Connect**:

- the address of a folder on your server. It begins with `https://`. In Nextcloud it is in Files, under Files settings, as WebDAV. re/read makes a folder named `reread-copy` there and uses nothing outside it,
- the user name,
- the password. If your server has app passwords, make one for re/read: you can cancel it later without changing your own password. Whether the password opens only one folder or everything the user has is decided by the server; re/read itself reads and writes only in `reread-copy`,
- the name of this device, for example `mac` or `phone`. Your other devices show the copy from this one under that name. It is the same setting as **Name of this device** higher on the page. After connecting you will see a message if the copy already has a device with the same name: give one of them another name, so that you can tell them apart. What they send is kept apart either way. You will also see it after installing re/read again, because what the earlier installation sent is still in the folder.

Firefox then shows its own window that requests your consent to data collection. re/read sends the data only to the server whose address you entered. Without the consent nothing is sent.

**The code.** The first device that connects makes a new copy and shows its code: 14 groups of four letters and digits. Write it down and keep it away from your devices. It is the key to the copy, and you need it to connect another device. Without it nobody can open the copy, including you, and with it anyone who has access to the server can read it. **Show code** shows it again on any connected device; press the code, or the icon beside it, to copy it. When a folder already holds a copy, **Connect** requests its code. Letter case, spaces and hyphens do not matter when you type it.

**Sending.** Once a device is connected, the foot of the reading list has a **Copy in your cloud** part with a **Send** button. It sends the saved phrases, the highlights and notes, the reading positions, and every article and book that is not on the server yet, with its pictures. Documents already there are not sent again, so the first sending takes the longest and the next ones are short. Settings, translation models and dictionaries are not sent. Keep the page open until the sending ends; a line shows which file is being sent. **Stop** ends it early: what has been sent stays on the server, and the next **Send** goes on from there. When the server refuses a file because of its size, the others are still sent and the refused ones are named; the largest file re/read sends takes 32 MB, and the limit is one of the server's settings.

**Downloading.** **Download**, beside **Send**, reads what your other devices have sent and shows it in the same frame as a backup: which documents, phrases and highlights are new here, what you changed there later than here, what would be deleted here, and how much there is to download. Nothing changes on this device until you press **Download** in the frame. The rules are those of a backup of everything, with the same box **Take what is newer in the copy too** (see **Reading on two devices** under [Backup and safety copies](#backup-and-safety-copies)). When several other devices have sent a copy, each has a frame of its own, one after another; **Cancel** leaves that copy out and goes on to the next.

The articles and books that are not here are downloaded one at a time, each with its pictures. **Stop** ends it early: what has been downloaded stays here, and the next **Download** goes on from there. A document whose files are not on the server in full, or do not open, is left out and named. The place you stopped at in an article is taken only when the article came from one device to the other; an article saved separately on each device keeps its own place. Settings are never taken from the copy. re/read remembers deletions for twelve months, so a copy sent more than a year ago is shown with a warning: documents and phrases deleted before that may come back with it.

To carry your reading both ways, press **Send** on one device and **Download** on the other, then the same in the other direction.

**What the server can see.** End-to-end encryption hides what is in the files, not that they are there. The server sees how many files there are, how large they are, when they were written and how many devices write there. It cannot read titles, addresses, texts or phrases. The files can be opened without re/read, with your code and the [`tools/decrypt.mjs`](../tools/decrypt.mjs) script; their format is described in [The sealed file](SEALED-FORMAT.md).

**Checking, changing, disconnecting.** **Check the connection** tries the address and the password and tells you whether this device's code opens the copy. **Change the connection** opens the form again, for example after a new password. **Disconnect** makes this device forget the address, the password and the code; the copy stays on the server, and to connect again you need the code. To delete the copy, delete the `reread-copy` folder on your server.

The copy cannot be set up in a private window, because the browser deletes everything re/read stores in one.

## The settings page

The settings page is grouped into sections: **Languages**, **Bubble and phrases**, **Reading view**, **Reading aloud**, **Data and copies**, **Switched-off sites**, **Custom CSS** and **About re/read**. A table of contents beside it follows what you are reading. The search field over it narrows the page to the settings whose name or description contains what you type; accents need not be typed. Every setting has its own address (`#s-<name>`), so a link to one lands on it. A **First steps** block at the top lists what a fresh installation still needs: a translation model or a dictionary, and the toolbar button pinned.

### Languages

- **Language pair**: the pair you translate from and to. The first dictionary you install sets it when no model is installed.
- **Translation models**: the installed models, each with an **Update** button when Mozilla publishes a new build, the catalogue of models to download, and a way to add a model from your own files. **Update the list** fetches Mozilla's current index, on that press only; the list shows the date it was fetched. Every download is verified before it is stored and can be cancelled (see the README's [Translation models](../README.md#translation-models)).
- **Use without a translation model** and its sub-option **Do not show the bubble when selecting text**: see [Reading without a translation model](#reading-without-a-translation-model).
- **Dictionaries**: below.

#### Dictionaries

The dictionaries section carries a catalogue of more than four hundred [WikDict](https://www.wikdict.com/) pairs; one click downloads and installs one. **Update the list** fetches WikDict's current listing, on that press only. When the fetched listing has a newer build of a dictionary you downloaded from the catalogue, that dictionary's row shows an **Update** button. Pressing it downloads the newer build and puts it in the place of the old one: the dictionary keeps its position in the order and the name you gave it. The old build keeps answering until the new one is complete, so a failed or cancelled update changes nothing. A dictionary added from files or from a link has no **Update** button. A dictionary from anywhere else you add yourself: from files (StarDict: `.ifo`, `.idx`, `.dict` or `.dict.dz`, optional `.syn`), or by pasting the address of its `.zip` archive under **Add a dictionary from a link**. The sources we know of, each stating its licence, are listed at [reapps.eu/read](https://reapps.eu/read#faq-dictionary-sources). Installed dictionaries are listed at the top, each with **Remove** and its attribution.

Two arrows on each row set the order in which the dictionaries' entries are shown: put the English-English one above the English-Polish one and its entries come first.

A dictionary's name comes from its file and can be a whole sentence, which breaks the heading of its entries into several lines. The **Display name** field under **Details** on its row takes a shorter one, up to 40 characters, and that name is the row's title and heads the dictionary's entries in the bubble, in the popup and on the phrases page; clearing the field brings the file's name back. Two dictionaries cannot be shown under one name.

For English-Polish, WikDict is the recommended start: 66,609 entries plus 51,721 alternative spellings in its `.syn` file (which is what lets `elevations` find `elevation`). FreeDict's `eng-pol` StarDict build (release 0.2.1) is mostly missing the Polish translations (checked 2026-08-11); other FreeDict pairs may be fine.

### Bubble and phrases

- **Show the underlines and the bubble only in the reader**: see [Underlines](#underlines) and [Firefox on Android](#firefox-on-android).
- **Show the sentence and dictionary entries right away**: see [Dictionary entries under the translation](#dictionary-entries-under-the-translation).
- **Show the action buttons in the translation bubble only after a click**: the bubble opens with the translation alone, and its buttons appear when you click it.
- **Bubble text size**: the size of the text and the buttons inside the bubble, on every page.
- **Save the sentence with the phrase**: see [Saving a phrase, and the sentence with it](#saving-a-phrase-and-the-sentence-with-it).
- **Underline other forms of saved words**: see [Underlines](#underlines).

### Reading view

- **Save pages you open to the offline reading list**: see [The offline reading list](#the-offline-reading-list).
- **Custom font**: the name of a font installed on the device, offered as **Custom** in the Aa panel's **Type** row.
- **Reading speed**: the number of words you read in a minute, used only for the reading time shown in the reading list and under a title.
- **Pages layout**: **Show the page footer with reading progress**, **Turning pages by touch** and **Page turn effect** (see [Pages and scroll](#pages-and-scroll)).

### Reading aloud

**Show the read-aloud buttons**, **Voice for reading aloud** (one per language) and **Voice speed**: see [Reading aloud](#reading-aloud).

### Data and copies

How much the extension stores, the table of the safety copies with the date of the last backup file, and **Back up the reading list**: see [Backup and safety copies](#backup-and-safety-copies).

**Copy in your cloud**: an optional encrypted copy on your own server, see [A copy in your cloud](#a-copy-in-your-cloud).

**Name of this device** is a short name for this device or browser profile, for example `mac`. It is optional, and required only for the [copy in your cloud](#a-copy-in-your-cloud). It is added to the backup file's name after the date, as in `reread-backup-2026-11-29-mac.zip`, so that backups written on different devices can be told apart. The file's name keeps only the letters a-z, digits, the hyphen and the underscore: a letter such as `ó` or `ł` is written as `o` or `l`, and a space or any other character becomes a hyphen. The line under the field shows the name a backup written today would have. If you use the copy in your cloud, the name is also written into it, encrypted like the rest, so that your other devices can show it. It is used for nothing else. It is the one setting a backup does not carry: importing a backup with **Restore the settings too** ticked does not change this device's name.

### Switched-off sites

The sites on which re/read does nothing: the list of the hostnames switched off from the toolbar popup, a field to add one by its address, and a way to remove each.

### Custom CSS

A field near the end of the settings page takes CSS rules of your own for the bubble, the reader page and the toolbar popup: never for the pages you read, and never for the settings page itself, so a wrong rule can always be undone there (clear the field and save). Rules that would load anything from the network (`url()`, `@import`, `@font-face`) are refused before they are stored. The names come from the stylesheets in the repository (`src/content/tooltip.js` for the bubble, `src/reader/reader.css`, `src/popup/popup.css`, `src/assets/page.css`), which the settings page links to at the installed version; they are kept from version to version where possible, and a change is announced in the release notes. The look of buttons, fields and the lines between rows comes from a few variables at the top of `src/assets/page.css` (`--ui-fill`, `--ui-edge`, `--ui-separator`, `--ui-radius-m` and others): a rule that sets one of them on `:root[data-reader-theme]` changes every button or field of a page at once (a rule on plain `:root` is outweighed by the chosen theme).

### About re/read

The installed version, a reminder that everything happens on this device (apart from a copy in your cloud, if you set one up), the link to the source code, **Show the first steps**, and **Support**: the ways to support the project and **Rate re/read**, aimed at the store your browser installed from.

## Firefox on Android

The same package works on Android, same version floor (Firefox 142). The popup opens from the ⋮ menu, under **Extensions**.

**Reader-only mode.** On a phone the extension starts in reader-only mode: ordinary pages are left alone, and selecting text offers two actions, opening the page in the reader (where translation, saving and underlining work as usual) and going to the reading list. The reason: the translation bubble and Android's own copy menu compete for the same spot on the screen. The mode is a regular setting (**Show the underlines and the bubble only in the reader**) and can be switched off for the full desktop behaviour.

**Getting to the reading list.** Press and hold on the text of any page and choose **Offline reading list** in the bubble, or open the popup (⋮ menu, **Extensions**, re/read). For a shortcut, open the reading list and choose **Add to shortcuts** in the Firefox menu: a tile on Firefox's start page (the page a new tab opens with) then opens it; a bookmark to the reading list page works the same way. **Add to Home screen** does not work for any extension's pages: the shortcut on the phone's home screen either never appears or shows a message that the app is not installed. That is a Firefox for Android limitation ([bug 1875695](https://bugzilla.mozilla.org/show_bug.cgi?id=1875695), open since 2024; Firefox accepts only `http` and `https` addresses in home-screen shortcuts), not something an extension can change. The tile and the bookmark contain the extension's internal address: it stays the same after an update, but changes after an uninstall and a fresh install, and the tile and the bookmark then have to be added again.

### Full screen on a phone

The reader's menu (the ⋮ button in the reader's own bar) has a **Full screen** row: Firefox hides its address bar, Android hides its status bar, and the article gets the whole screen. The Back button or the back gesture brings them back; the row reads **Exit full screen** meanwhile and does the same. Firefox's own setting **Scroll to hide toolbar** hides the address bar only while a finger scrolls down and shows it again at every scroll up; the page-turn keys of an e-reader never hide it. A browser accepts the request only from a press, never from a page on its own, so after Firefox reopens the reader's tab the row has to be pressed again. The rest of what full screen does (the button in the bar of every page where the bar has room for it, the settings and the saved phrases opened from the reader's menu staying in full screen) is described under [Full screen](#full-screen).

**Private tabs** are described under [Private tabs in Firefox](#private-tabs-in-firefox).

## Keyboard shortcuts

| Key | Where | Action |
|---|---|---|
| `Alt`+`Shift`+`R` | any page | open the page in the reader |
| `Esc` | any page | close the bubble |
| `PgDn` / `PgUp` | reader | turn the page: a screenful of text with the last line kept on top, whole lines under the bar |
| `⌥`+`↓` / `⌥`+`↑` | reader, macOS | the same page turn, for keyboards without page keys |
| `Space` / `Shift`+`Space` | reader, voice off | the same page turn |
| `↓` `↑` | reader, Pages layout | next / previous page |
| `→` `←` | reader, Pages layout, voice off | next / previous page |
| `Home` / `End` | reader, Pages layout | first / last page of the text (in a long book: of the text around the page shown) |
| `PgDn` / `PgUp`, `→` `←`, `↓` `↑`, `Space` / `Shift`+`Space` | reader, a picture shown over the window | next / previous picture of the document |
| `Home` / `End` | reader, a picture shown over the window | first / last picture of the document |
| `Space` | reader, during read-aloud | pause / resume |
| `←` `→` | reader, during read-aloud | previous / next sentence |
| `<` `>` | reader, during read-aloud | slower / faster |

The read-aloud keys work only while the voice is reading; with the voice off, Space turns the page like `PgDn`. Keys pressed inside text fields, in open dialogs or on focused buttons are left alone; the one dialog with keys of its own is the picture shown over the window.
