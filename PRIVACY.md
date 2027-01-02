# Privacy policy for re/read

Last updated: 1 January 2027. This document is kept in the extension's repository, so
every change to it is a commit anyone can read: [`PRIVACY.md`](https://github.com/fundacja-reborn/reread-webext/blob/main/PRIVACY.md).

## The short version

re/read collects nothing. There is no account, no server of ours, no telemetry, no analytics,
no advertising and no profiling. Nothing you read, select, save or search for leaves
your device, unless you set up the optional copy in your Dropbox or on your own server
(see *Sync through your cloud*). That copy is encrypted on your device before it is sent.

We run no server for re/read, and re/read sends its publisher no data of any kind, not even a count of installations. The only figures we see are statistics that others show us: the add-on stores report installations, and Dropbox shows the publisher of an app how many accounts use it and how active it is (see *Sync through your cloud*).

## What re/read stores, and where

Everything the extension keeps is stored in your browser's local extension storage on
your device: four IndexedDB databases (`reread-vocab`, `reread-articles`, `reread-dicts`,
`reread-models`) and the extension's `storage.local`, which holds the settings, the
safety copies of the vocabulary, the highlights and the reading list, and the date of your
last backup export with the counts it held. A fifth database, `reread-cloud`, is made only when you
set up sync through your cloud. None of it is synced
to any account, and none of it can be read by the pages you visit (what a page can see of
the extension's work on it is described under *Page content*); you can look at all of it in
the browser's developer tools, under the extension's own origin.

In a private window, Firefox gives the extension's pages a separate database that is
deleted when the private session ends. The pages fill it from the safety copies, which a
private session reads and never writes: an article saved, a book imported, a highlight made
or anything deleted in a private window is gone with the session, and nothing about that
session remains in the copies. Saved phrases are the one exception - they are handled by
the extension's background, which is never private, and are kept; so are the two counts
kept with a phrase (below), which a private window adds to like any other.

| What | Why it is stored |
|---|---|
| Saved phrases with their meanings, two counts per phrase (how many times you opened its bubble, how many times it occurred in the texts you finished), the day you marked a phrase **Learned** if you did, the dates on which you last changed its meanings and whether it is learned, and, only when you turn on **Save the sentence with the phrase**, the sentence each phrase was saved in (or, for a phrase saved without one, the sentence its bubble was next opened in) - see *Page content* | To underline them on later pages and show your meaning again; the counts, to help you decide what you have learned; the Learned mark, to keep a learned phrase off the pages without losing it; the sentence, for a flashcard that shows the phrase in use |
| Translation models you downloaded | So translation works offline |
| Dictionaries you installed | So dictionary lookups work offline |
| Articles and books you saved to the reading list: the text, the address, the title, the author and the name of the site when the page or the file gives them, the language and the length, and the dates on which you saved each one and marked it as read | So they open with no network, and after the original page has changed or gone; the rest, to show what each one is in the list and in the reader |
| Highlights, notes and reading positions, with the dates on which you last opened each document and last moved in it | To open a document again the way you left it, and to know which of your devices has the later place |
| Tags you put on articles and books in the reading list | To find a document by them in the list |
| For an article, a book, a highlight or a saved phrase you deleted, for twelve months: a one-way code (SHA-256) of its address, or of the book's title and author (for a highlight, of its document's address or title, the moment it was drawn and its words; for a saved phrase, of its language pair and its words), and the date of the deletion | So that a backup can take the deletion to your other device, and what you deleted does not come back with that device's next backup |
| For a saved article or a book that asked about the language pair in the reader: the pair you switched to over it, or the pair whose offer you closed | To open the document under its own pair, and not to offer the same pair over it again |
| Only when you set up sync through your cloud: the key the copy is encrypted with, and what the device connects with - for your own server the address of the folder, the user name and the password; for Dropbox a token, which is a long code Dropbox gives this device when you allow the connection, and the identifier of your account there (all in `reread-cloud`); a random number that names this device in that folder, the time of the last sending, how many files were still to send, the time of the last download, whether you turned on **Send automatically** and **Download automatically**, a one-way code (SHA-256) of what was sent last, which copies of your other devices have been taken already (the random number of each device, with the date and the size of its copy), when re/read last looked for them by itself, how many deletions made there wait for your answer with a one-way code of them, and when and why automatic sending or downloading last failed (in `storage.local`) | To send the copy without typing the password or signing in at Dropbox every time; to show you the code of the copy again; to tell you when it was last sent and downloaded, and what went wrong; to send and download automatically only when something has changed |
| While you connect to Dropbox: the name you typed for the device, and a random value without which the code from Dropbox cannot be used (in the tab's own storage). They are used for an hour at most, and deleted when you connect, press **Cancel** or close the tab | To let you finish connecting when the browser reloads the settings while you are on Dropbox's page |
| Settings, including the list of sites you switched re/read off on | To keep your choices between sessions |

The password, the token and the key are stored as they are, like everything else in the extension's storage: someone who can use your browser profile can read them, and can read the reading list next to them as well. Web pages cannot. They are in no backup, no export and no safety copy. **Disconnect** in Settings deletes the address, the user name, the password, the token and the key from this device.

Uninstalling the extension deletes all of it, because the browser deletes an
extension's storage together with the extension. You can also remove any part of it
from inside the extension itself: individual phrases (**Delete** on the **Learned** list of
the saved phrases page, or **Delete all learned phrases** there), individual
articles and books (**Delete**), models and dictionaries (their sections in
Settings), and the per-site off switches (Settings, **Switched-off sites**). Deleting an
article or a book removes everything stored for it - text, pictures, highlights, notes, tags and
the reading position - from the database and from the safety copy in `storage.local`.
What stays for twelve months is the date of the deletion with a one-way code of the address (for a
book, of its title and author), and both are written into the backup of everything, never into a
selection. The address cannot be read from the code, but someone who has your backup file and
guesses an address can check whether you deleted it. The same is kept for a single highlight you
delete, or make longer or shorter, in a document that stays, and for a saved phrase you delete from
the Learned list. Nothing of this is kept for a document or a highlight deleted in a private window.
Saved phrases are not part of an article: a phrase you saved while reading it is stored in
your vocabulary, without any record of where it came from, and is kept there until you delete
it from the Learned list - deleting the article does not delete the phrase. Marking a phrase
**Learned** does not delete it either: it takes the phrase off the pages and moves it to that
list, with everything stored for it and the day you marked it. The same holds for the
sentence saved with a phrase (see *Page content*): it is stored with the phrase, not with the
article, so deleting the article does not delete it either.

You can export your data at any time to files on your disk: everything at once, as one
`.zip` backup from the reading list - the reading list with its highlights, tags, reading positions
and, if you tick the box, pictures; the books with their text, tags, pictures and reading positions,
if you tick their box; every saved phrase with its sentence and counts; the settings, including the sites you switched re/read off on and your custom CSS - or the parts
on their own: vocabulary as TSV (two columns, or three with the saved sentences, for Anki), a
selection of the reading list - articles and books - as a `.zip` of the same kind, highlights
as Markdown, and any one article or book as an EPUB or Markdown file of its own, written from
the copy stored here (with the pictures already kept with it; nothing is fetched for the file).
The browser saves those files the way it saves any download; they are not uploaded
anywhere. They are not encrypted either: a backup is an ordinary `.zip` file, and anyone who
can open it can read what it holds. Where a file goes after the browser has saved it is your
decision, and re/read has no part in it. The backup's file name carries the date it was written on and, if you typed one
in the settings, your name for the device; that name is kept in the settings on this device,
is also written into the encrypted copy in your cloud, if you set one up, is used for nothing else, and is the one setting a backup does not carry. Importing a backup writes only what is missing here and changes nothing already
saved, with two exceptions that are yours to choose: the settings in it replace yours only when
you tick the box, and the place you stopped at, the read mark, the tags and the title of a document already here, the meanings and the learned mark of a phrase already here, and the colour and the note of a highlight and the note on a whole document already here, follow the file only while the box for that is ticked (it is offered ticked for a backup of everything, and one press unticks it). With the same box, a document, a highlight or a saved phrase you deleted on the other device is deleted here, after the import frame has named it, unless you did something in it here after that deletion. To tell the later version from the earlier one, re/read keeps the date on which you last changed a document's title, its tags and its read mark, a phrase's meanings and its learned mark, a highlight's colour and note, and the note on a whole document, on your device and in the backup file.

## What leaves your device

For its downloads the extension has the addresses of exactly two servers built in, and connects to them
only after you click a button: on the Settings page, or **Download** in the reader's bubble,
which downloads the translation model and the dictionary for the text you are reading:

- **`storage.googleapis.com`** - the storage where Mozilla publishes its translation
  models: the list of models and the model files themselves.
- **`download.wikdict.com`** - the [WikDict](https://www.wikdict.com/) catalogue: the
  list of available dictionaries and the dictionary files themselves.

These are ordinary file downloads. Like any download, they let the server that sends the
file see your IP address and your browser's user agent; re/read adds no identifier,
no cookie and no query of its own, and sends nothing about you, your vocabulary or
the pages you read. Opening the Settings page makes no request at all - the lists
shown there come from a copy included in the extension until you press **Update the list**,
and each list shows the date it was last fetched.

Three more kinds of request happen only when you ask for them. The first two go to addresses that are not built into the extension. The third, the copy in your cloud, goes to your own server or to your Dropbox, whichever you choose, and has a section of its own below. Dropbox's addresses are built in, and are used for nothing else.

The first is **Add a dictionary from a link** on the Settings page: it downloads a
dictionary archive from the address you paste there - once, without cookies or referrer,
when you press **Download** - and the server at that address sees what any download shows
it: your IP address and your browser's user agent. The address is yours: the extension
suggests none, and a link is followed wherever its host sends it, the way the browser's
own download would be; when it led to another server, the Settings page says which. The
archive is unpacked and checked on your device exactly like files you pick by hand, and
only `https` addresses are accepted.

The second is **Download pictures**, a row in the reader's menu
over a saved article - the same act as **Download and show in the text** on the line under
the article's title that says how many pictures it has. It downloads that article's pictures
from the addresses the pictures point at - the site the article came from, its image
server, or another site the page embedded a picture from - once, without cookies or
referrer, and only when you press it. Each of those servers sees what it saw when the
page first showed you the pictures: your IP address and your browser's user agent,
nothing more. The extension never downloads a picture on its own; a saved article
contains only text until you press that row or that line. Once the pictures are
downloaded, the line disappears and the menu row changes to **Remove pictures**, which
deletes them again. The **Pictures** row of the reader's Aa panel only changes how stored
pictures are shown - large, small or hidden - and makes no request: while it is set to
**Hidden**, the button on the line reads **Download without showing**, and after the
download the line shows how many pictures are hidden. The pictures of a book come from the `.epub` file you import and
are stored with the book at that moment; no request is made for them, ever. A Markdown
text you import keeps its pictures only as the addresses written in the file; nothing is
fetched for them either.

Apart from these two servers and Dropbox, no server's address is built into the extension. No fonts, scripts or images are loaded
from outside the extension, there is no crash reporting, no A/B testing and no update
check of the extension's own (updates are handled by the browser and the add-on store you
installed from, under their policies). A download from one of the two built-in addresses
that a server redirects to another host is refused rather than followed, so those two are
the only addresses the extension's own downloads can come from; only a link you pasted
yourself is followed where it leads, and the Settings page names the host it ended at.
The custom CSS you can type on the settings page is
checked before it is stored, and a rule that would load anything (url(), @import, @font-face)
is refused - so it cannot add another address either.

A few ordinary links leave the extension's own pages: on the Settings page, under
**Support**, the foundation's site, its donation page and the review page of the add-on
store your browser installed re/read from; under **Sync through your cloud**, an article on our blog and the two pages of Dropbox
where you allow the connection and where you can withdraw it; in the popup, the foundation's support page; at
the foot of the Settings page, the source code on GitHub. They are links, not requests:
nothing is fetched until you press one, a press opens that site in a new tab the way any
link would, and the extension sends it nothing about you.

You do not have to take our word for it: watch the network panel in the browser's
developer tools, read the source code (the extension is published unminified, exactly as it
is in the repository), or simply turn the network off - translation, dictionaries, the
reading list and everything else keep working.

## Sync through your cloud

This is optional and off until you set it up. It carries your library between your devices: you press **Send** on one device and **Download** on another. You can also turn on **Send automatically** and **Download automatically**. In Settings, under **Data and copies**, you can connect this device to your Dropbox, or to a folder on a server that speaks WebDAV (for example your Nextcloud) with its address, a user name and a password. re/read then keeps an encrypted copy of your library in a folder named `reread-copy` there. Settings offers these two choices and selects neither for you. The Dropbox account or the server is yours, or one you chose: we do not run it, and we receive nothing of the copy. In this section, "the server" means Dropbox or your own server, whichever you chose.

**Connecting to Dropbox.** You allow the connection on Dropbox's own page, `www.dropbox.com/oauth2/authorize`. re/read does not load that page: Settings shows its address as a link, and you open it. The link contains the identifier re/read has at Dropbox and a random value made for this one sign-in, and nothing about you. You sign in there and not in re/read, so re/read never receives your Dropbox password. Dropbox then shows you a code, which you enter in Settings. In exchange for the code Dropbox gives this device a token, a long code with which it can connect again without another sign-in. The permission is for one folder, which Dropbox keeps for re/read: there re/read can list, read, write and delete files, and it cannot reach your other files. re/read does not request your name or your e-mail address from Dropbox.

**When it connects.** Only when you press **Connect** or **Check the connection** in Settings, or **Send** or **Download** on the page **Sync through your cloud** in the reader (and **Download** once more in the frame that shows what is new, for the texts and pictures of the documents that are not on this device). Without a press it connects only if you turn on **Send automatically** or **Download automatically**, which are off until you do. With the first on, it also sends after you add a document, and when you go back from a document to the reading list, if anything has changed since the last sending. With the second on, it also looks for new copies from your other devices when you open the reading list or come back to it, at most every 15 minutes, and downloads what is new. Nothing is sent or downloaded on a schedule, or while re/read is closed. With Dropbox there is one more occasion, to withdraw the permission you gave there: when you press **Disconnect**, when you press **Cancel** after Dropbox has accepted your code, and when you connect the device again, to the same Dropbox or to another place. Requests to Dropbox go to two addresses, `api.dropboxapi.com` and `content.dropboxapi.com`. Requests to your own server go to the address you entered and to no other. The Firefox version requests your consent to sending data before the first connection, because Firefox requires it; without the consent nothing is sent.

**What is sent.** Everything in this list is sent encrypted. The articles and books of the reading list: their text, pictures, addresses, titles (also the original one, if you changed it), authors, names of the sites, languages, lengths, tables of contents, tags, reading positions and read marks. Highlights and notes. Saved phrases with their language pair, meanings, counts, the **Learned** mark and, if you save them, sentences. The dates kept with all of these: when a document was saved, last opened, last moved in and marked as read, when a highlight was made, when a phrase was saved and last counted, and when you last changed any of them. The one-way codes of what you deleted with the dates of the deletions, described above. The name you gave the device, so that your other devices can show whose copy it is, the version of re/read and the time of the sending. The other settings, models and dictionaries are not sent. **Connect** itself sends nothing of this: in an empty folder it writes one small encrypted file with nothing in it, so that your next device can tell that another one is connected to the folder, and requests the code of the copy.

**How it is protected.** The copy is end-to-end encrypted: every file is encrypted on your device (AES-256-GCM) with a key made on your device, and cannot be read without that key, not by Dropbox and not by anyone else with access to the server. The key is never sent. It is shown to you as a code, which you enter on your other devices; without the code nobody can open the copy, and we cannot recover it. If you enter it by mistake where the code from Dropbox belongs, re/read recognises it on your device and does not send it. The format is described in [`docs/SEALED-FORMAT.md`](https://github.com/fundacja-reborn/reread-webext/blob/main/docs/SEALED-FORMAT.md).

**What the server sees.** What any server sees when you connect to it: your IP address and your browser's user agent. It also sees whose connection it is: Dropbox knows your account, and that the program connecting is re/read; your own server receives the user name and password you entered for it. In the folder it sees how many files there are, how large each one is, when it was written, and how many devices write there. The names of the files are random numbers and codes made with your key: no title, no address and no text can be read from them. What is done with this is governed by the policy of Dropbox or of your server's operator, not by this one.

**What we see.** Nothing of the copy. Your device connects to the server directly. The token and the password stay on your device, and we have no access to your account, your folder or your files. re/read is registered at Dropbox as an app, and Dropbox shows the publisher of an app statistics about it: how many accounts use it and how active it is. These are totals, without names or e-mail addresses, so we do not know who uses it. re/read does not ask Dropbox for your name or your e-mail address either. About a copy on your own server we see nothing at all.

Only `https` addresses are accepted, no cookies are sent, and when the server redirects to another address re/read stops instead of sending your password or the token there.

**What a download does.** It reads the copies your other devices have sent and decrypts them on your device. Nothing in your library is added, changed or deleted until you confirm it in the frame that shows what is new. Only if you turn on **Download automatically** is what is new or changed added without the frame; even then nothing is deleted until you confirm it. When a copy brings nothing new there is no frame, and re/read keeps one thing from it without asking: the one-way codes and dates, described above, of what you deleted on that device. They contain no title and no address, and because of them an older copy from a third device does not bring back what you deleted. The requests are for the files themselves, with one exception: a download deletes the files of a document on the server when they are damaged and cannot be opened, or when a part of a large one is missing, so that the next **Send** on a device that has the document writes them again. Nothing else is reported to the server.

**Ending it.** **Disconnect** deletes from this device what it connects with - the address, the user name and the password, or the token - and the key. A sending or a download that is still under way in another tab ends. With Dropbox, re/read then also withdraws the permission you gave it there. When that fails, for example because there is no network, the device is disconnected all the same, and Settings shows the address of the page where you can withdraw the permission yourself: `www.dropbox.com/account/connected_apps`. The copy stays on the server until you delete the `reread-copy` folder there. Dropbox keeps deleted files for some time so that they can be restored, for how long depends on its rules and your plan; they stay encrypted. A document you delete in re/read disappears from the copy later: a later sending removes its file once none of your devices has the document and the file is at least a day old.

## Reading aloud

Reading aloud uses the browser's own speech synthesis (the standard Web Speech API). The
extension passes the text to the browser and nothing else; it makes no network request
for speech.

Some browsers add online voices to that engine - Chrome's "Google ..." voices, Edge's
"... Online" voices - which send the text to the browser maker's server to be spoken.
The browser marks them as online voices, and re/read does not use them: they never appear
in a voice list and never speak. When the device has no offline voice for a language,
re/read does not read that language aloud and shows a message, instead of letting the
browser pick an online voice.

One thing remains outside the extension's control: a voice that the operating system
provides and the browser reports as offline can still be generated by the system over the
network, if the system is set up that way. That is a matter of your operating system and its
privacy policy, not of re/read, and it applies to every application that speaks on that
system. Firefox for Android is the one browser that lists no voices at all; there re/read
hands the text to the browser with the language alone, and the system's speech engine
picks the voice, under the system's own settings.

## Language detection

Before a selected phrase is translated, re/read checks which language it is in, so that a page
in your own language is not fed to a translation model built for another one. The reader also
checks the language of a book or an article that declares none, so that it can offer the
language pair that fits the text. Both use the
browser's built-in language detector (the `i18n.detectLanguage` extension API), which is Compact
Language Detector (CLD): in Firefox CLD2, compiled into the browser and run in a worker that
ships with it; in Chromium-based browsers CLD3, linked into the browser itself. Both run on your
device, load no model from the network and send nothing anywhere: the text never leaves the
browser. We have checked this in both browsers' source code, not only in their documentation
(Firefox: `toolkit/components/translations/LanguageDetector.sys.mjs` and the `cld-worker.js` it
starts; Chromium: `extensions/renderer/api/i18n_hooks_delegate.cc`, built on `third_party/cld_3`).
Safari provides no such detector; there re/read skips the check and behaves as before. This is
unrelated to the browsers' own page-translation features (Chrome's "Translate this page", Firefox
Translations), which re/read does not use.

What the detector is handed: at most one sentence - the sentence around the selection, or the
selection itself when there is no sentence around it - cut to 400 characters, and only when you
select text with a translation model switched on. Never the page, its address or its title.

In the reader it is also handed one paragraph of an opened book or article, cut to the same 400
characters: the first paragraph of at least 80 characters, or the beginning of a text made of
shorter lines. This happens only when the text declares no language, a language pair is chosen
and the device has a pair that translates from another language - only then could the answer
become an offer - and once per text for as long as the reader page stays open. The answer is
used to show the offer of another pair and is not stored. A text that declares its language is
never handed to the detector for this, and neither is a document whose offer you closed or whose
pair you switched to earlier: what is kept with such a document is the pair, not the detector's
answer.

The same paragraph is handed to the detector in one more case: no language pair is chosen, the
text declares no language, and you select text in the reader while no translation model is
installed. The result is used to choose the pair shown in the bubble for download. It is
requested once per text, as above, and is not stored.

What we can and cannot promise: re/read does not control the browser's code. Today's
implementations are local and the API is documented as CLD-based; we check both browsers' source
code again with every release of re/read and update this section if anything changes. Should a
browser ever back this call with a network service, re/read would stop using it before the next
release. Where the detector is missing, re/read simply skips the check.

## Hyphenation

The **Hyphenation** row in the reader's Aa panel (off unless you turn it on) lets the browser
break words at the end of a line, in the language the page or book declares. re/read sets one
CSS property for it (`hyphens: auto`) and does nothing else: no text is handed to anything, and
nothing is downloaded for it. The hyphenation patterns are the browser's own, and we have checked
in the browsers' source code where they come from.

Firefox carries its own set inside the browser package, on desktop and on Android alike
(`intl/locales/moz.build` lists the 47 languages; `intl/hyphenation/glue/nsHyphenationManager.cpp`
loads them from the package and from nowhere else). Chromium-based browsers read the system's
patterns on Android (`/system/usr/hyphen-data`, in `content/browser/hyphenation/hyphenation_impl.cc`)
and the operating system's on macOS (`third_party/blink/renderer/platform/text/apple/hyphenation_apple.cc`);
on Windows and Linux they use a "Hyphenation" component that the browser itself downloads
through its component updater - registered when the browser starts
(`chrome/browser/component_updater/registration.cc`) and fetched on the browser's own schedule,
whether or not any page ever asks for hyphenation; a page that asks only reads what the updater
has already put on the disk (`chrome/browser/component_updater/hyphenation_component_installer.cc`).
Safari asks the operating system (`Source/WebCore/platform/text/cf/HyphenationCF.cpp` in WebKit).
Which languages are covered is the browser's and the system's business; a language without
patterns, and a page that declares no language, is simply not hyphenated.

## Page content

The part of the extension that runs on web pages reads the text of the pages you visit,
in order to find your saved phrases in it and underline them. This happens entirely in your browser's memory, on
your device. The text is not stored, not sent and not indexed; nothing is written
anywhere except what you yourself keep: a phrase you save - a phrase of up to four words
is saved as soon as you select it and its translation arrives, longer ones wait for
**Save** - and the article you open in the reader, which is kept in the reading list by
default (a setting turns that off). Only your own selecting and clicking count: a page's
own scripts cannot select a phrase or press a button on the extension's behalf.

Two counts are kept with each saved phrase, on your device like the phrase itself: how
many times you opened its bubble (clicked its underline, or selected it again), and how many
times it occurred in the texts you finished in the reader - a book's text as you read on
past it, or an article you marked as read - each with
the time it last happened. They are shown on the saved phrases page, which can order the
list by them. They record no page, no title and no text: not where you met the phrase, only
how often. A page you read outside the reader adds to the first count only, when you open a
bubble on it, and to nothing else - apart from the sentence described next, once you have
turned that on. Marking a phrase **Learned** keeps its counts; deleting the phrase from the
Learned list deletes them with it.

One more thing can be kept with a saved phrase, and only after you turn on **Save the
sentence with the phrase** in Settings - it is off until you do: the sentence around the
phrase when you saved it from the bubble. It is the sentence as the page shows it, at most one
sentence and at most 600 characters, without its translation; it records no page, no title
and no address. It is shown under the phrase on the saved phrases page and written into the
third column of the file that **Export for Anki** makes. It goes into your backup files and, if you
set one up, into the encrypted copy in your cloud; otherwise it never leaves your device. Only the first sentence is kept - saving the same phrase again changes its
meanings, not the sentence. A phrase you save from the **Add a phrase** field has no sentence.
A phrase imported from a file has the sentence from the file's third column, if any, whatever
the setting says - the file is your own; for a phrase already saved, the file's sentence is
added only when the phrase has none. For a phrase that has no sentence - saved before you
turned the setting on, from the **Add a phrase** field, or from a file without one - the
sentence around it is saved the next time you open its bubble on a page: one sentence, under
the same limits, and only while the setting is on. Deleting a phrase from the Learned list
deletes its sentence with it (marking it **Learned** keeps it); switching the setting off saves
no new sentences, and the ones already saved are kept.

A page you have switched re/read off on (the toolbar popup, or the list in Settings)
is not read at all: no scan, no underlines, no bubble. The one thing that still works
there is opening the page in the reader yourself, with the keyboard shortcut or the
toolbar popup - that reads the page, like on any other site, because you asked.

What a page can see of this: on a page where your saved phrases are underlined, the page's own scripts can tell that re/read is installed and which of the page's words are underlined. The underlines are drawn with the browser's highlight registry, which the page shares - that is what makes them possible without changing the page's HTML, and it is also what lets the page look at them. A page learns nothing else: not the rest of your vocabulary, not the bubble, not what you save. The **Show the underlines and the bubble only in the reader** setting keeps ordinary pages free of underlines and of the bubble, so with it on no page can tell that re/read is there. Two smaller things a page can notice, on any setting: the bubble's container appears in the page for as long as the bubble is shown (its contents are sealed off), and reading a phrase aloud uses the page's speech queue, which the page can see is busy.

## Permissions

| Permission | Why it is needed |
|---|---|
| `storage` | Your vocabulary and settings, in the browser's local extension storage. Never synced by the browser. |
| `unlimitedStorage` | Translation models are tens of megabytes and dictionaries can be larger; the browser's default quota is not enough for them. |
| `<all_urls>` (access to all websites) | Saved phrases are underlined on every page where they appear, so the content script has to be able to run everywhere. This is a broad permission: it means the extension can read the pages you visit. It reads them locally to find your saved phrases, and sends nothing. There is no narrower permission for "every page you might read". The same permission lets Settings and the reading list connect to your Dropbox or your own server, if you set up sync through your cloud. |
| `contextMenus` (the right-click menu) | The **re/read** entries in the right-click menu on any web page - **Open in reading view** and **Offline reading list** - for whoever never pinned the toolbar button. It adds two rows to the browser's menu and reads nothing from the page; the browser shows no consent prompt for it. |
| `offscreen` (Chrome/Chromium package only) | Chromium runs the extension's background part as a service worker, which cannot start the worker thread the translation engine runs in. A single hidden document (offscreen document) runs that worker instead. It grants no access to any page or to any data. |

There is deliberately nothing else: no `tabs`, no `webRequest`, no `cookies`, no
`downloads`, no `history`, no `bookmarks`.

## Data sharing

re/read does not collect user data, so there is nothing to share. The optional copy in your cloud goes, encrypted, from your device to your Dropbox or your own server, because you send it there, and we have no access to it. An add-on store may still name kinds of data in its entry for re/read: the stores also count data that you send to your own cloud as collected, and that encrypted copy is all it refers to. No data is sold, rented, transferred to third parties, used for advertising, used to build profiles, or used for creditworthiness or lending purposes. No data is used for any purpose unrelated to the extension's single purpose, which is translating and saving phrases while you read and keeping a local reading list.

## Children

The extension collects no data from anyone, of any age.

## Changes to this policy

If it changes, the change is a commit in the public repository, with the date at the
top of this file updated. The version of the policy that applies to you is the one
published here.

## Who is behind re/read

re/read is made by **Fundacja Reborn**, a non-profit foundation registered in Poland
(KRS 0000708416, NIP PL7343554397), ul. Lwowska 35/5, 33-300 Nowy Sącz. In the
language of the GDPR the foundation would be the data controller - but in this case there
is no data to control, because the extension sends it nothing and it operates no service
the extension connects to. That includes the optional copy in your cloud, which goes to your Dropbox or to a server you chose.

The foundation's [general privacy policy](https://reapps.eu/privacy/) covers re/notes
and re/task, which do have accounts and a server. re/read has neither, and this
document is its policy.

## Contact

Questions, or something here that does not match what the code does:
[open an issue](https://github.com/fundacja-reborn/reread-webext/issues) or write to
dev@reapps.eu.

re/read is free software under
[AGPL-3.0-or-later](https://github.com/fundacja-reborn/reread-webext/blob/main/LICENSE).
