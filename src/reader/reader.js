/**
 * The reader page: an article when the reader was pointed at one, the reading
 * list when it was not.
 *
 * Three things happen to a live page here and each is somewhere else's
 * decision:
 *
 *   - the page arrives as one answer to one question (`read-page`). Nothing
 *     about it is stored at either end;
 *   - Readability runs *here*, on a document parsed by `DOMParser`, which has no
 *     browsing context and therefore runs nothing and loads nothing. Not in the
 *     content script, where 88 KB would be paid for by every page anybody opens,
 *     and not in the background, which has no DOM in Chromium;
 *   - what comes out is rebuilt element by element from an allowed list
 *     (`src/lib/reader/`), never assigned as `innerHTML`.
 *
 * The reading list is the one deliberate exception to "nothing is stored": a
 * press on Save writes the *rebuilt* article - our own markup, exactly what is
 * on screen - to the extension's database, so it can be read again with no
 * network at all. On open it goes through the rebuild again: defence in depth,
 * cheap, and it means entries saved before a tightening of the allowed list
 * are held to the new list, not the old one.
 */

import {
  refresh as refreshHighlights,
  supported as highlightsSupported,
  unregister as unregisterHighlight,
} from "../content/highlighter.js";
import {
  bubbleOpen,
  bubbleOwns,
  dismiss,
  reportRead,
  rescan,
  restretch,
  start,
  stop as stopReadingSide,
} from "../content/reading.js";
import { applyReading } from "../lib/appearance.js";
import { clearableField } from "../lib/clear-field.js";
import { ReadLedger } from "../lib/counting.js";
import { dresser } from "../lib/user-css.js";
import { inPrivateContext, webext } from "../lib/browser.js";
import { onStorageChanged } from "../lib/storage-changes.js";
import { receiveDocuments } from "../lib/cloud/receive.js";
import { UNWRITTEN, momentSaid } from "../lib/cloud/words.js";
import { fileSize, localizePage, megabytes, plural, speedFactor, t, uiLocale } from "../lib/i18n.js";
import { whenIdle } from "../lib/idle.js";
import { privateNote } from "../lib/private-note.js";
import { languageName, pairLabel } from "../lib/language.js";
import {
  CONFIG_KEY,
  DEFAULTS,
  MEASURE,
  SIZE,
  TTS_RATE,
  chosenPair,
  effectiveLayout,
  effectivePictures,
  effectiveTouchTurn,
  isAlign,
  isFont,
  isHyphens,
  isLineHeight,
  isLayout,
  isLibrarySort,
  isLinks,
  isParagraphs,
  isPictures,
  isTheme,
  platformOs,
  readConfig,
  writeConfig,
} from "../lib/config.js";
import { armFullscreenTool } from "../lib/fullscreen-tool.js";
import { lookUpAnswer } from "../lib/dict/lookup.js";
import { catalogDictionaries } from "../lib/dict/catalog.js";
import { fetchDictionaryFiles, storeDictionary, withImportLock } from "../lib/dict/install.js";
import { readLiveDictionaries } from "../lib/dict/live.js";
import { listDictionaries } from "../lib/dict/store.js";
import { sourceOf as dictionarySource } from "../lib/dict/updates.js";
import { installModel } from "../lib/models/install.js";
import { readLiveModels } from "../lib/models/live.js";
import { registryModels } from "../lib/models/registry.js";
import { listModels } from "../lib/models/store.js";
import { detectLanguage, textLanguage } from "../lib/detect.js";
import { pagesChanged, pagesWordStands } from "../lib/reader/pages-word.js";
import { pairToInstall } from "../lib/reader/pair-install.js";
import {
  declined,
  declinedLanguage,
  ownPair,
  pairForLanguage,
  pairRowStands,
  sampleOf,
  worthHearing,
} from "../lib/reader/pair-offer.js";
import { pairChoices } from "../popup/choices.js";
import { describeError } from "../lib/messages.js";
import { ErrorCode, Message, asPage, asPageRequest, asResult, ok } from "../lib/protocol.js";
import { NO_BASE, buildArticle } from "../lib/reader/article.js";
import { bookFrame } from "../lib/reader/book-frame.js";
import { dropParts, hiddenTwins, keepsAll, saidTwice } from "../lib/reader/hidden-twins.js";
import { bringsBack, freeFigures, lostFigures, pageFigures } from "../lib/reader/lost-figures.js";
import {
  MAX_DOWNLOAD_BYTES,
  SOURCE_ATTRIBUTE,
  pictureRatio,
  pictureSources,
  picturesLine,
  picturesState,
  picturesSummary,
} from "../lib/reader/pictures.js";
import {
  boxSide,
  firstSegments,
  openingPicture,
  rememberedPicture,
  segmentSide,
} from "../lib/reader/gallery.js";
import { sourceOf, webAddress } from "../lib/reader/source.js";
import { bodyBoxes, lostParts, mendBody, partsHeld } from "../lib/reader/split-body.js";
import { freshTitle, pageHeadings, withoutSiteName } from "../lib/reader/page-title.js";
import {
  ARTICLES_ENTRY,
  archiveAccount,
  archivePictures,
  articlesEntry,
  bookPictureEntryName,
  fromArchiveText,
  pictureEntries,
} from "../lib/store/articles-archive.js";
import { fileOrder } from "../lib/store/articles-file.js";
import {
  asCloudState,
  asDocState,
  asMarksState,
  asPictureState,
  asRoomState,
  cloudState,
  docState,
  marksState,
  pictureState,
  pressSeen,
  roomState,
  underPicture,
  withPress,
} from "../lib/reader/history-state.js";
import { asRoomRequest } from "../lib/room-frame.js";
import { importKind } from "../lib/reader/import-kind.js";
import { exportUnits, promisedPictures } from "../lib/reader/export-progress.js";
import { bookUnits, importUnits, pictureCount, progressMeter } from "../lib/reader/import-progress.js";
import { speechAction } from "../lib/reader/keys.js";
import { readingTime, wordsIn } from "../lib/reader/length.js";
import { wordless } from "../lib/matcher/words.js";
import {
  NOTE_BADGE_REACH,
  asNote,
  compareMarks,
  comparePoints,
  fitsProse,
  handleAt,
  inheritedChanges,
  isMarkColor,
  markRecord,
  mergePlan,
  mergedNote,
  noteBadgePlace,
  placeMark,
  reanchorMarks,
  reshapePlan,
  withoutMark,
} from "../lib/reader/marks.js";
import {
  BLOB_SAMPLES,
  EDGE_COOLDOWN_MS,
  EDGE_TURN_FIRST_MS,
  EDGE_TURN_REPEAT_MS,
  FLASH_HOLD_MS,
  atEdgeFor,
  blobTrusted,
  curtainTop,
  edgeReached,
  edgeSwipe,
  edgeTurn,
  edgeWheel,
  edgeWheelStart,
  edgeZone,
  meantPress,
  onPage,
  pageAt,
  pageOpeningOn,
  pageFootCount,
  pagePercent,
  pageTops,
  pictureOpening,
  reopenedPage,
  revealTarget,
  swipeIntent,
  tapIntent,
  turnMotion,
  turnTarget,
  wheelPixels,
  wheelTurn,
  windowEdge,
} from "../lib/reader/pages.js";
import { edgeKeyTurn, foldSnap, pageStep, pageTurn } from "../lib/reader/paging.js";
import {
  FOLD_REACH,
  POSITION_SAVE_DELAY,
  blockAtLine,
  fineScrollTop,
  measuredPercent,
  openedAgain,
  placeMovedAt,
  positionRecord,
  restoredIndex,
  withMove,
} from "../lib/reader/position.js";
import { chapterOf, hitsInText, isSearchableQuery } from "../lib/reader/search.js";
import { isUnderlineWeight } from "../lib/underline.js";
import { BACK_ROAD_KEY, READER_SOURCE_KEY, readReaderPress, writeReaderTab } from "../lib/session.js";
import {
  fromArticlesFile,
  importPlan,
} from "../lib/store/articles-file.js";
import {
  allArticles,
  allPositions,
  deleteArticle,
  deletePictures,
  getArticle,
  getArticleMeta,
  getPictures,
  getPosition,
  importArticles,
  listArticles,
  putArticle,
  putPicture,
  putPosition,
  setArticlePair,
  setArticleMoments,
  setArticleTags,
  setArticleTitle,
  setCredit,
  setPictures,
  setReadAt,
  setWords,
} from "../lib/store/articles.js";
import { captionActPicture, dressCaptions } from "./caption-acts.js";
import { originFacts, rowFacts, rowSays } from "./row-facts.js";
import { rowNote } from "./row-note.js";
import { openTagsDialog, tagsDialogOpen } from "./tags-dialog.js";
import { openTagsManage, tagsManageOpen } from "./tags-manage.js";
import { exportDocument } from "./export-doc.js";
import { importMarkdown } from "./import-markdown.js";
import {
  captionOf,
  closeGallery,
  configureGallery,
  galleryOpen,
  pictureReady,
  showGallery,
  stepGallery,
  storedPicturePlace,
} from "./picture-gallery.js";
import { savePictures } from "./pictures.js";
import { entryReader, listEntries, packArchive } from "./zip.js";

/** @typedef {import("../lib/store/saved-article.js").SavedMeta} SavedMeta */
/** @typedef {import("../lib/store/book.js").BookMeta} BookMeta */
/** @typedef {import("../lib/store/articles-archive.js").PictureRef} PictureRef */
import { packableBlocks } from "../lib/book/blocks.js";
import { carriedPosition, sameNamed, sameText } from "../lib/book/replace.js";
import {
  NOTE_MARK,
  countFromOne,
  isBareNoteMark,
  isReferenceLink,
  markNumber,
  notesByOrder,
  textBefore,
} from "../lib/book/notes.js";
import {
  cappedToc,
  headingEntries,
  isPlace,
  placeEntry,
  renderedEntries,
  wantsPlaces,
} from "../lib/book/toc.js";
import {
  allBookPictures,
  allBookSegments,
  bookPictureIndexes,
  bookPictureSegments,
  carryBookRow,
  deleteBook,
  deleteBookPictures,
  getBook,
  getBookPicture,
  getBookPictures,
  getBookSegment,
  listBooks,
  putBook,
  putBookPicture,
  putBookSegment,
  setBookPair,
  setBookMoments,
  setBookReadAt,
  setBookTags,
  setBookTitle,
  setBookToc,
  setBookWords,
  sweepOrphanSegments,
} from "../lib/store/books.js";
import {
  BOOKS_ENTRY,
  MAX_BOOK_TEXT_BYTES,
  bookPictureRows,
  bookTextEntryName,
  booksAccount,
  booksImportPlan,
  fromBookText,
  fromBooksIndex,
  toBookText,
  toBooksIndex,
} from "../lib/store/books-file.js";
import {
  BACKUP_ENTRIES,
  SELECTION_FILENAME,
  backupEntries,
  fromManifest,
  isNewerBackup,
} from "../lib/store/backup-file.js";
import { backupFilename } from "../lib/store/backup-name.js";
import {
  fromProgressFile,
  momentsAlone,
  plannedDocuments,
  plannedTagged,
  plannedTitled,
  progressOfIndex,
  progressPlan,
} from "../lib/store/progress-file.js";
import { backupReminder, exportFirst, readExportStamp, stampOf, writeExportStamp } from "../lib/store/export-stamp.js";
import {
  booksOf,
  fromMarksCopy,
  isMarksCopy,
  marksImportPlan,
  missingByKind,
  planWrites,
  rowsOfPlan,
} from "../lib/store/marks-copy.js";
import { MARKS_FILENAME, toMarksFile } from "../lib/store/marks-file.js";
import { fromSettingsFile, restoresSettingsUnasked } from "../lib/store/settings-file.js";
import { newerPhrases, phrasesToTake } from "../lib/store/phrase.js";
import { normalize } from "../lib/normalize.js";
import { allPhrases, listRemovedPhrases, phraseTotal } from "../lib/store/vocab.js";
import { fromVocabularyFile } from "../lib/store/vocabulary-file.js";
import { MarkPart, withChange } from "../lib/store/changed.js";
import {
  RemovedKind,
  articleIdentity,
  bookIdentity,
  fromRemovedFile,
  keptRemovals,
  lastBorn,
  lastTouched,
  markIdentity,
  phraseIdentity,
  removalKey,
  removalPlan,
} from "../lib/store/removed.js";
import { listRemoved, recordRemoved } from "../lib/store/removed-rows.js";
import { completeLibraryCopy, restoreLibrary } from "../lib/store/library-copy.js";
import {
  allDocNotes,
  docNotesFor,
  allMarks,
  allMarksRows,
  getDocNote,
  getDocNotePart,
  getMarks,
  putDocNote,
  putMarks,
  putMarksRows,
  restoreMarks,
} from "../lib/store/marks.js";
import { keptTitles, readMarksBackup } from "../lib/store/marks-backup.js";
import { asCredit, creditNames } from "../lib/store/credit.js";
import { Segment, emptySentence, savedArticle } from "../lib/store/saved-article.js";
import {
  commonTags,
  hasTag,
  renamedTags,
  sameTags,
  sharedTags,
  tagKey,
  tagLabel,
  tagUse,
  withShared,
  withoutTag,
} from "../lib/store/tags.js";
import { identityTitle, liveTitle } from "../lib/store/title.js";
import { watchToolbarScheme } from "../lib/theme-icon.js";
import {
  canSpeak,
  primaryLanguage,
  setSpeechOff,
  reflectSpeech,
  speak,
  speechOwner,
  speechPhase,
  speechSupported,
  stop as stopTts,
  voicesFor,
  watchSpeech,
} from "../lib/tts.js";
import { readNoteParts, standsInNote } from "./book-notes.js";
import { articleOf, bookOf } from "./cloud-contents.js";
import { armCloudCopy } from "./cloud-copy.js";
import { armOfferLists, byPlace, byTitle } from "./offer-lists.js";
import { bringsAnything, broughtSaid, comingDocuments, comingUnits, isOldCopy, receivingSaid } from "./cloud-receive.js";
import {
  closeDocSearch,
  configureDocSearch,
  openDocSearch,
  resetDocSearch,
  storedBlockText,
} from "./doc-search.js";
import { importEpub } from "./import-book.js";
import {
  configureLibrarySearch,
  dismissLibrarySearch,
  librarySearchShown,
  startLibrarySearch,
} from "./library-search.js";
import {
  DETAIL_JOIN,
  NO_TAG_FILTER,
  PANEL_ROWS,
  articleEntry,
  bookEntry,
  keptPicks,
  libraryView,
  panelTags,
  pickedState,
  searchButtonState,
  searchOptionsShown,
  tagFilterOn,
  uncounted,
  withAllPicked,
  withTagPressed,
  withUntaggedPressed,
} from "./list-view.js";
import { chosenTagButtons, tagPanelRows } from "./tag-filter.js";
import { walkTagList } from "./tag-list.js";
import { markRows, marksListView } from "./marks-list.js";
import {
  adoptPaintedMark,
  anchorOf,
  clearMarkPaint,
  markAt,
  markEdges,
  paintMarks,
  paintedRangeOf,
  proseTextOf,
  quoteOfSpan,
  rangeWithin,
} from "./marks-view.js";
import {
  carryOnReading,
  configureReading,
  forgetReading,
  readingState,
  readingVoice,
  skipSentence,
  startReading,
  stopReading,
  toggleReading,
} from "./read-aloud.js";

/** Vendored, loaded by its own script tag, and the only global this page uses. */
const Readability = /** @type {ReadabilityConstructor} */ (
  /** @type {Record<string, unknown>} */ (globalThis)["Readability"]
);

// First, so that everything after it - notices, rows, titles - lands on a page
// already speaking the catalogue's language.
localizePage();
// Then the private-browsing sentence, when this page runs in one: what an
// empty list would otherwise say wrongly, said first and in the catalogue's
// words (`private-note.js`).
privateNote();
// The views own their scroll: the list starts at its top, a document at its
// remembered place (D98). A browser also restoring offsets on history steps
// (D102) would fight both - and always a beat late, over a view just rebuilt.
history.scrollRestoration = "manual";
// The toolbar icon follows the browser's scheme where the manifest cannot
// say so (Chromium, no theme_icons there) - a no-op on Firefox.
watchToolbarScheme();
// The colophon's version, from the one place that knows it. The line itself
// shows only over the list views (reader.css) - the document view is somebody
// else's text and the room disappears around it.
const versionSpan = document.getElementById("version");
if (versionSpan !== null) versionSpan.textContent = webext().runtime.getManifest().version;

const notice = document.getElementById("notice");
const noticeText = document.getElementById("notice-text");
const noticeAct = /** @type {HTMLButtonElement | null} */ (document.getElementById("notice-act"));
const noticeClose = document.getElementById("notice-close");
const article = document.getElementById("article");
const titleElement = document.getElementById("title");
const bylineElement = document.getElementById("byline");
const factsElement = document.getElementById("facts");
const contentElement = document.getElementById("content");
const originalLink = document.getElementById("original");
// The site under the title (D232): the line, the link in it and the name the
// link shows - the menu row's door, where a reader who never opens the menu
// meets it.
const sourceLine = document.getElementById("source");
const sourceLink = document.getElementById("source-link");
const sourceSite = document.getElementById("source-site");
const brandButton = document.getElementById("brand");
const displayButton = document.getElementById("display");
const displayPanel = document.getElementById("display-panel");
const menuButton = document.getElementById("menu");
const menuPanel = document.getElementById("menu-panel");
const panelScrim = document.getElementById("panel-scrim");
const navToc = document.getElementById("nav-toc");
const navSearch = document.getElementById("nav-search");
const navLibrary = document.getElementById("nav-library");
const navMarks = document.getElementById("nav-marks");
// The document's note row (D282): the words say Add or Edit, set by script.
const navNote = document.getElementById("nav-note");
// The row that renames the document (D307), and the dialog it opens.
const navTitle = document.getElementById("nav-title");
// The note itself under the title (D284), and the door to the dialog beside it.
const docNoteLine = document.getElementById("doc-note");
const docNoteText = document.getElementById("doc-note-text");
const docNoteEdit = document.getElementById("doc-note-edit");
const docNoteAdd = document.getElementById("doc-note-add");
const docNoteLabel = document.getElementById("doc-note-label");
// The row that opens the document's tags (D331), the tags themselves under
// the title, and the door to the dialog beside them.
const navTags = document.getElementById("nav-tags");
const docTagsLine = document.getElementById("doc-tags");
const docTagsText = document.getElementById("doc-tags-text");
const docTagsEdit = document.getElementById("doc-tags-edit");
const docTagsAdd = document.getElementById("doc-tags-add");
const navVocabulary = document.getElementById("nav-vocabulary");
const navSettings = document.getElementById("nav-settings");
const navPictures = document.getElementById("nav-pictures");
const navGallery = document.getElementById("nav-gallery");
// The acts on the document itself, in the menu as well (D272): the read mark
// and Delete of the rows around the article, where a long text keeps them in
// reach - a book wears those rows only at its beginning and its end (D270).
const navMarkRead = document.getElementById("nav-mark-read");
const navMarkReadLabel = document.getElementById("nav-mark-read-label");
const navDelete = document.getElementById("nav-delete");
const navFullscreen = document.getElementById("nav-fullscreen");
const fullscreenTool = document.getElementById("fullscreen");
/**
 * Asks the bar's full-screen tool (`lib/fullscreen-tool.js`) whether the row
 * still has room for it - the one change it cannot see for itself is the
 * bar unfolding from behind its ribbon, which lays the row out again. A
 * no-op until the tool is armed, below with the other wiring.
 */
let refreshFullscreenTool = () => {};
// The row's two lines live inside the button (Michał's smoke, 2026-08-29: a
// hint standing under the row behind its own separator read as a second,
// dead row): the label, and the line that says where the press reaches or
// how it went.
const navPicturesLabel = document.getElementById("nav-pictures-label");
const navPicturesHint = document.getElementById("nav-pictures-hint");
// The line under the header (D231): the row's offer where a reader who never
// opens the menu meets it - the sentence, and the one press beside it.
const picturesOffer = document.getElementById("pictures-offer");
const picturesOfferText = document.getElementById("pictures-offer-text");
const picturesOfferButton = document.getElementById("pictures-offer-button");
// The export rows (D229): the document on screen as a book file or as a
// text page, each with the line under it that says what the file is and,
// after a press, what was written.
const navExportEpub = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("nav-export-epub")
);
const navExportEpubHint = document.getElementById("nav-export-epub-hint");
const navExportMarkdown = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("nav-export-markdown")
);
const navExportMarkdownHint = document.getElementById("nav-export-markdown-hint");
// The box the bar and its panels stand in - measured, not styled, from here:
// while an article is on screen it is stuck over the text, and the voice needs
// to know how much of the window's top it covers.
const chromeBox = document.querySelector(".reader-chrome");
const chromeTab = document.getElementById("chrome-tab");
const sizeValue = document.getElementById("size-value");
const measureValue = document.getElementById("measure-value");
const fontOwn = /** @type {HTMLButtonElement | null} */ (document.getElementById("font-own"));
const listenButton = /** @type {HTMLButtonElement | null} */ (document.getElementById("listen"));
const voiceSetting = document.getElementById("voice-setting");
const voiceChoice = /** @type {HTMLSelectElement | null} */ (
  document.getElementById("voice-choice")
);
const pairSetting = document.getElementById("pair-setting");
const pairChoice = /** @type {HTMLSelectElement | null} */ (document.getElementById("pair-choice"));
const underlineSetting = document.getElementById("underline-setting");
const rateSetting = document.getElementById("rate-setting");
const rateValue = document.getElementById("rate-value");
const speechBar = document.getElementById("speech-bar");
// The paged layout's pieces of chrome (D233, D238): the paper over the cut
// line at the foot of a page and over its head, the foot's strip with the
// page count, the count's second home in the bar, and the count as a
// screen reader hears it. In the foot's strip since D278: the count's own
// element, and the button that opens the contents.
const pageCurtain = document.getElementById("page-curtain");
const pageHead = document.getElementById("page-head");
const pageFooter = document.getElementById("page-footer");
const footCount = document.getElementById("page-foot-count");
const footToc = document.getElementById("page-foot-toc");
const pageCount = document.getElementById("page-count");
const pageLive = document.getElementById("page-live");
// The line of ink on the page's edge while a stretched range waits there
// for the page to turn (D239).
const pageEdge = document.getElementById("page-edge");
// The band in ink for the beat a page turns on e-ink paper (D251).
const pageFlash = document.getElementById("page-flash");
const speechPlayButton = document.getElementById("speech-play");
const speechPlayLabel = document.getElementById("speech-play-label");
const library = document.getElementById("library");
const librarySegments = document.getElementById("library-segments");
const libraryCount = document.getElementById("library-count");
const libraryEmpty = document.getElementById("library-empty");
const libraryRows = document.getElementById("library-rows");
const libraryFilter = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-filter")
);
// The field's own cross (D306; `lib/clear-field.js`, the one the saved
// phrases' filter wears): Firefox draws none on a search field, and without
// it the only way to take a search back was to select the words and delete
// them. A press does what an emptied field does - the whole list at once.
const libraryFilterCross =
  libraryFilter === null
    ? null
    : clearableField(libraryFilter, {
        label: t("reader_filter_clear"),
        onClear: () => {
          if (forgetLibrarySearch()) void refreshLibrary();
          updateSearchControls();
        },
      });
// The deep search's own furniture (D119): the checkbox line under the
// filter, and the section its results stand in.
const librarySearchToggle = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-search-toggle")
);
const librarySearchGo = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-search-go")
);
// The line under the field with the box for the saved texts (D315): it
// comes with the search (`showSearchOptions`).
const librarySearchOptions = document.getElementById("library-search-options");
const librarySearchSection = document.getElementById("library-search");
const libraryPager = document.getElementById("library-pager");
const libraryPageLabel = document.getElementById("library-page-label");
const libraryPrev = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-prev")
);
const libraryNext = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-next")
);
// The list's own line over the rows (D152, D313): the filter's count or the
// anchor to the transfer section on its left, the Select button on its
// right - and the bar that stands in that line's place inside the mode: the
// Select all box with the number it covers, the two acts over what is
// ticked, and the cross that closes it.
const libraryTools = document.getElementById("library-tools");
const libraryNarrowed = document.getElementById("library-narrowed");
// The filter by tags (D332): its door on the list's line, the list that
// drops from it with the field that finds a tag, the chosen tags on the
// line that says what the reading list is narrowed to, and the selection
// bar's act that puts tags on the ticked documents.
const libraryTagsButton = document.getElementById("library-tags");
const libraryTagPanel = document.getElementById("library-tag-panel");
const libraryTagFind = /** @type {HTMLInputElement | null} */ (document.getElementById("library-tag-find"));
const libraryTagList = document.getElementById("library-tag-list");
const libraryChosen = document.getElementById("library-chosen");
const libraryTagsClear = document.getElementById("library-tags-clear");
const libraryTagManage = document.getElementById("library-tag-manage");
const libraryPickTags = /** @type {HTMLButtonElement | null} */ (document.getElementById("library-pick-tags"));
const librarySort = /** @type {HTMLSelectElement | null} */ (document.getElementById("library-sort"));
const libraryPickToggle = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-pick")
);
const libraryPickLine = document.getElementById("library-pick-line");
const libraryPickAll = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-pick-all")
);
const libraryPickAllLabel = document.getElementById("library-pick-all-label");
const libraryPickCount = document.getElementById("library-pick-count");
const libraryPickExport = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-pick-export")
);
const libraryPickDelete = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-pick-delete")
);
const libraryPickClose = document.getElementById("library-pick-close");
// The offline promise's fold and its two places (D313): over the list while
// the list holds nothing, under it once there is a row to read.
const libraryHow = /** @type {HTMLDetailsElement | null} */ (document.getElementById("library-how"));
const libraryHowTop = document.getElementById("library-how-top");
const libraryHowEnd = document.getElementById("library-how-end");
const exportButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-export")
);
// The selection's two file buttons (D229): every ticked document as a
// file of its own.
const exportEpubButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-export-epub")
);
const exportMarkdownButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-export-markdown")
);
const importButton = document.getElementById("library-import");
const importWaits = document.getElementById("library-import-waits");
const importInput = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-import-file")
);
const importConfirm = document.getElementById("library-import-confirm");
const importSummary = document.getElementById("library-import-summary");
const importSample = document.getElementById("library-import-sample");
/** The frame's lists and the dialog that shows a long one whole (D371). */
const offerLists = armOfferLists({
  dialog: /** @type {HTMLDialogElement | null} */ (document.getElementById("import-list-dialog")),
  heading: document.getElementById("import-list-title"),
  rows: document.getElementById("import-list-rows"),
  cross: document.getElementById("import-list-close"),
});
// Two lines of a copy from the reader's server (D365): that it is an old
// one, and how much there is to download.
const importOld = document.getElementById("library-import-old");
const importSize = document.getElementById("library-import-size");
const importRun = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("library-import-run")
);
const importCancel = document.getElementById("library-import-cancel");
// The import at work: the bar over the whole of it and the line naming the
// part being written (`lib/reader/import-progress.js`).
const importProgress = document.getElementById("library-import-progress");
const importBar = /** @type {HTMLProgressElement | null} */ (
  document.getElementById("library-import-bar")
);
const importStage = document.getElementById("library-import-stage");
// The backup of everything's offer (D213): one line per part the file
// holds, and the box that decides about the settings.
const importParts = document.getElementById("library-import-parts");
const importSettingsRow = document.getElementById("library-import-settings-row");
// The box that lets the file's newer reading progress in (D311) - not to be
// taken for the import's own progress bar below, which has the shorter name.
const importReadingProgressRow = document.getElementById("library-import-reading-progress-row");
const importReadingProgress = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-import-reading-progress")
);
const importSettings = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-import-settings")
);
const transferLine = document.getElementById("library-transfer-status");
const exportLine = document.getElementById("library-export-status");
const lastBackupLine = document.getElementById("library-last-backup");
const transferSection = document.getElementById("transfer");
const transferTitle = document.getElementById("transfer-title");
const transferTabs = document.getElementById("transfer-tabs");
const transferImport = document.getElementById("transfer-import");
const transferExport = document.getElementById("transfer-export");
const exportPicturesRow = document.getElementById("library-export-pictures-row");
const exportPictures = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-export-pictures")
);
const exportPicturesLabel = document.getElementById("library-export-pictures-label");
const exportBooksRow = document.getElementById("library-export-books-row");
const exportBooks = /** @type {HTMLInputElement | null} */ (
  document.getElementById("library-export-books")
);
const exportBooksLabel = document.getElementById("library-export-books-label");
// The export at work: the bar and the line under the transfer section's
// buttons, the import's own pair (`lib/reader/export-progress.js`).
const exportProgress = document.getElementById("library-export-progress");
const exportBar = /** @type {HTMLProgressElement | null} */ (
  document.getElementById("library-export-bar")
);
const exportStage = document.getElementById("library-export-stage");
// The page of the copy in the reader's cloud (D370), on a device connected
// to the reader's own server (D364, D365): its elements and its presses are
// the module's own; what a download brings is offered in the import's frame.
const cloudCopy = armCloudCopy({
  gather: cloudLibrary,
  nextPaint,
  makeWay: () => {
    closeImportOffer();
    transferStatus("");
  },
  offer: offerCloudCopy,
  known: cloudKnown,
  came: cloudCame,
});
const navCloud = document.getElementById("nav-cloud");
const libraryCloudLink = document.getElementById("library-cloud-link");
const libraryCloudDoor = document.getElementById("library-cloud-door");
const cloudSettings = document.getElementById("cloud-settings");
const cloudTitle = document.getElementById("cloud-copy-title");
// The highlights page (D108): the reading list's furniture repeated - a
// filter, an empty state, the rows, a pager - plus the scoped page's title
// line, its own export, and the template a row's copy button is cloned from.
const marksSection = document.getElementById("marks");
const marksDocLine = document.getElementById("marks-doc");
// The scoped document's own note under that line (D282), and its edit act.
const marksDocNote = document.getElementById("marks-doc-note");
const marksDocNoteText = document.getElementById("marks-doc-note-text");
const marksDocNoteEdit = document.getElementById("marks-doc-note-edit");
const marksFilter = /** @type {HTMLInputElement | null} */ (
  document.getElementById("marks-filter")
);
const marksCount = document.getElementById("marks-count");
const marksEmpty = document.getElementById("marks-empty");
const marksRowsList = document.getElementById("marks-rows");
const marksPager = document.getElementById("marks-pager");
const marksPageLabel = document.getElementById("marks-page-label");
const marksPrev = /** @type {HTMLButtonElement | null} */ (document.getElementById("marks-prev"));
const marksNext = /** @type {HTMLButtonElement | null} */ (document.getElementById("marks-next"));
const marksExportButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("marks-export")
);
// The way down to the export over the rows (D152/D153), the line under the
// export button that says what it wrote, and the heading that says whose
// quotes the page holds.
const marksTransferLink = document.getElementById("marks-transfer-link");
const marksTitle = document.getElementById("marks-title");
// The notes export's own line (each report under its own press, D153).
const marksNotesLine = document.getElementById("marks-notes-status");
const marksCopyIcons = /** @type {HTMLTemplateElement | null} */ (
  document.getElementById("marks-copy-icons")
);
const marksOpenIcon = /** @type {HTMLTemplateElement | null} */ (
  document.getElementById("marks-open-icon")
);
const marksSpeakIcon = /** @type {HTMLTemplateElement | null} */ (
  document.getElementById("marks-speak-icon")
);
const marksNoteIcon = /** @type {HTMLTemplateElement | null} */ (
  document.getElementById("marks-note-icon")
);
const marksOriginalIcon = /** @type {HTMLTemplateElement | null} */ (
  document.getElementById("marks-original-icon")
);
const marksDeleteIcon = /** @type {HTMLTemplateElement | null} */ (
  document.getElementById("marks-delete-icon")
);
const bookImportLine = document.getElementById("book-import-status");
const bookReplaceBox = document.getElementById("book-replace");
const bookReplaceSummary = document.getElementById("book-replace-summary");
const bookReplaceRun = document.getElementById("book-replace-run");
const bookReplaceKeep = document.getElementById("book-replace-keep");
const bookNote = document.getElementById("book-note");
const bookNoteText = document.getElementById("book-note-text");
const bookNoteSwitch = document.getElementById("book-note-switch");
const bookNoteSettings = document.getElementById("book-note-settings");
// The two quiet steps around a book's text in the scroll layout (D270): back
// to the earlier text over the first line, on with the reading under the
// last. The ids are the pager's they replace - names a reader may have
// dressed with a rule of their own (D176).
const segmentNavTop = document.getElementById("segment-nav");
const segmentNavEnd = document.getElementById("segment-nav-end");
const segmentEarlierButton = document.getElementById("segment-prev");
/** The step under the text: it says the text above it was read to its end (D209). */
const segmentOnwardButton = document.getElementById("segment-next-end");
// The book's table of contents (D116): the dialog the menu's row opens.
const tocDialog = /** @type {HTMLDialogElement | null} */ (
  document.getElementById("toc-dialog")
);
const tocRows = document.getElementById("toc-rows");
const tocCloseButton = document.getElementById("toc-close");
const actions = document.getElementById("actions");
const toLibraryButton = document.getElementById("to-library");
const keepButton = document.getElementById("keep");
// The finishing acts under the article's last line - finishing is done
// where the finishing happens: the read mark, and since D185 Delete beside
// it. Their twins are the menu's rows (D272); the pair that stood over the
// title as well is gone since D341.
const actionsEnd = document.getElementById("actions-end");
const toLibraryEndButton = document.getElementById("to-library-end");
const markReadEndButton = document.getElementById("mark-read-end");
const removeEndButton = document.getElementById("remove-end");
// The highlighter (D106): the pen in the bar, the toolbar standing at the
// foot of the window for as long as the pen is in the hand (D107), and the
// two pins that point out the mark the toolbar is about.
const markerButton = /** @type {HTMLButtonElement | null} */ (document.getElementById("marker"));
const markBar = document.getElementById("mark-bar");
const markCopyButton = document.getElementById("mark-copy");
const markCopyLabel = document.getElementById("mark-copy-label");
const markNoteButton = document.getElementById("mark-note");
const markDeleteButton = document.getElementById("mark-delete");
const markPinStart = document.getElementById("mark-pin-start");
const markPinEnd = document.getElementById("mark-pin-end");
// The two turns in that toolbar (D242), offered in the paged layout alone.
const markTurnPrev = document.getElementById("mark-turn-prev");
const markTurnNext = document.getElementById("mark-turn-next");

// The room of this extension standing over the reading (D243): the settings
// or the saved phrases, in a frame this page builds and takes away.
const roomBox = document.getElementById("room");

// The note dialog and the badges of the noted marks (D118).
const markNoteBadges = document.getElementById("mark-note-badges");
const noteDialog = /** @type {HTMLDialogElement | null} */ (
  document.getElementById("note-dialog")
);
const noteQuote = document.getElementById("note-quote");
const noteText = /** @type {HTMLTextAreaElement | null} */ (document.getElementById("note-text"));
const noteSaveButton = document.getElementById("note-save");
const noteCancelButton = document.getElementById("note-cancel");
const noteCloseButton = document.getElementById("note-close");

// The dialog that renames the document on screen (D307): one field, and
// under it the name the document came with while another one stands.
const titleDialog = /** @type {HTMLDialogElement | null} */ (
  document.getElementById("title-dialog")
);
const titleField = /** @type {HTMLInputElement | null} */ (document.getElementById("title-field"));
const titleOriginal = document.getElementById("title-original");
const titleOriginalText = document.getElementById("title-original-text");
const titleRestoreButton = document.getElementById("title-restore");
const titleSaveButton = document.getElementById("title-save");
const titleCancelButton = document.getElementById("title-cancel");
const titleCloseButton = document.getElementById("title-close");

/**
 * What is on screen: a live page's article, a saved one, a book's segment, or
 * the list (null). A fresh object every time something renders, so a slow
 * answer can tell that the view it was fetched for is gone by identity alone.
 * For a book, `url` is its id - the same name it goes by everywhere else.
 * An article carries the names under its title (D390), for the row a save of
 * a live page writes.
 *
 * @type {{ origin: "live" | "saved", url: string, credit?: import("../lib/store/credit.js").Credit }
 *   | { origin: "book", url: string, segmentIndex: number, segmentCount: number }
 *   | null}
 */
let shown = null;

/**
 * Whether the highlighter is on (D106) - a tool in the hand, never a setting:
 * every document opens with the pen away, and nothing about it is stored.
 */
let markerOn = false;

/**
 * The marks of the document on screen, in reading order, as the database has
 * them - every segment of a book, not just the part showing. Mutated
 * optimistically: a stroke paints the moment it lands and the write follows,
 * with `shown`'s identity guarding the answer like every other slow reply.
 *
 * @type {import("../lib/reader/marks.js").Mark[]}
 */
let docMarks = [];

/**
 * The reader's note on the document on screen (D282) - undefined for none,
 * and for a page the list does not hold. Read with the row behind the view
 * (`refreshActions`), so it stands fresh whenever the row is asked about,
 * and the title of that row, for the note dialog's line over the box: the
 * one text the dialog shows about what the note is on.
 *
 * @type {string | undefined}
 */
let docNote;
let docTitle = "";

/**
 * The name the document on screen came with, while the reader's own title
 * stands in its place (D307) - undefined while the title is the document's
 * own, and over a page the list does not hold. Read with the row, like the
 * title beside it, for the rename dialog's line under the field.
 *
 * @type {string | undefined}
 */
let docOriginalTitle;

/**
 * The tags of the document on screen (D331) - none over a document without
 * them, and over a page the list does not hold. Read with the row, like the
 * title, for the line under the title and for the dialog that changes them.
 *
 * @type {readonly string[]}
 */
let docTags = [];

/**
 * Whether the reading list holds the document on screen (D334) - what the
 * tags' line under the title stands by since it is the way to a first tag
 * too, and the note's line since D336: a page not saved yet has no row for
 * a tag or a note to live on. Read with the row, like the tags.
 */
let docKept = false;

/**
 * The save of pictures under way, if one is (D145): which article's, the
 * handle that stops it, and the row's label as of the last picture - kept
 * here because the row is redrawn whenever the actions are, and a redraw
 * during a save must show where the save stands.
 *
 * @type {{ url: string, controller: AbortController, label: string } | null}
 */
let picturesTask = null;

/**
 * What the last press of the pictures row came to - "11 of 12 pictures
 * saved", "Pictures removed" - shown under the row for the article it was
 * about, until another one is on screen.
 *
 * @type {{ url: string, text: string } | null}
 */
let picturesNote = null;

/**
 * Whether a document is being written as a file of its own (D229) - by an
 * export row of the menu or by the selection's buttons. One at a time: a
 * document's whole text and pictures stand in memory while its file is
 * written, and the rows and buttons grey until it is.
 */
let documentExport = false;

/**
 * Which export of the transfer section is writing right now - the backup
 * (or the selection's file, the same button), or the ticked documents as
 * book files or as text pages - and nothing while none is. The one lock of
 * the section's exports: a second press, on the same button or on another,
 * waits for the report of the first. Until 2026-11-15 the backup had none,
 * and a press repeated over a silent page started a second file.
 *
 * @type {"backup" | import("./export-doc.js").ExportFormat | null}
 */
let exportBusy = null;

/**
 * What the last press of an export row came to - "Exported to X (1.2 MB)",
 * "The document could not be exported" - shown under the row for the
 * document and the format it was about, until another document is on
 * screen; the pictures row's own pattern.
 *
 * @type {{ url: string, format: import("./export-doc.js").ExportFormat, text: string } | null}
 */
let exportNote = null;

/**
 * The `blob:` addresses the pictures on screen are shown through, revoked
 * when the article leaves the screen (`renderArticle`).
 *
 * @type {string[]}
 */
let shownPictures = [];

/**
 * Which of a book's pictures the stretch on screen shows (D319): the
 * address each is asked for by in the text, to its row's index - what
 * tells a picture of the text on screen from one that has to be read from
 * the database. Empty over an article, whose pictures all stand in its
 * text.
 *
 * @type {Map<string, number>}
 */
let shownBookRows = new Map();

/**
 * Where each picture of the book on screen is first shown (D319,
 * `firstSegments`), read once for the book - at the first look that needs
 * it - and kept while the book stays on screen. Null until then, and again
 * once another document stands here or the book's pictures are removed.
 *
 * @type {{ url: string, segments: Map<number, number> } | null}
 */
let bookPicturePlaces = null;

/**
 * The picture that was shown when the last look through a document's
 * pictures was closed, and where the text stood under it (D319,
 * `rememberedPicture`).
 *
 * @type {{ url: string, at: number, place: import("../lib/reader/gallery.js").ReadingPlace | null } | null}
 */
let lastPicture = null;

/** Whether a look through the pictures is being opened - its first picture
 *  still being read - so a second press does not open a second one. */
let galleryOpening = false;

/**
 * Where the reading stood before the text was moved to a picture's place
 * (D319): what the notice's press goes back to. Null whenever that notice
 * does not stand. The place is the row a save would have written; beside
 * it, for a text read by scrolling, the render it was measured over and
 * how far that one was scrolled - while the same render stands, the way
 * back is to that very line of the window, the title over an article's
 * first paragraph included, which a place counted in blocks cannot name.
 *
 * @type {{
 *   url: string,
 *   position: import("../lib/reader/position.js").ReadingPosition,
 *   view: { origin: "live" | "saved", url: string }
 *     | { origin: "book", url: string, segmentIndex: number, segmentCount: number },
 *   scrolled: number,
 * } | null}
 */
let readingBefore = null;

/**
 * The two facts the header line says about the text on screen (D226): how
 * many words it holds - counted off the same markup a save would write, so
 * the header and the list row can never disagree - and how many of the
 * reader's saved phrases the paint found in it: null until something is
 * painted, and wherever there is nothing to paint (`onPainted`).
 */
let shownWords = 0;
/** @type {number | null} */
let foundPhrases = null;

/**
 * The whole book's length, for the line under its title (D270): a number
 * once counted, null while a book from before the count (D226) waits for its
 * sum, undefined over a document that is not a book - whose length is the
 * text on screen (`shownWords`).
 *
 * @type {number | null | undefined}
 */
let wholeBookWords;

/**
 * The addresses whose reader said no on this way in: deleted from the
 * article, or from the list. The default keep (D124) is only ever on the way
 * in - and this tab's way in is the live page, which a reload of the tab, or
 * Back onto it from the settings walk, renders again. Without this the page
 * would be kept again the moment after it was deleted (Michał's report,
 * 2026-08-29: Delete, then Back, and the article stood on the list again).
 * Kept in `sessionStorage` so a reload of the tab remembers.
 *
 * A no is about one way in, not about the address for good: the press that
 * pointed the reader here is stamped (`ReaderSource.at` - the same stamp
 * that makes a second press on the same tab reach the reader at all), and
 * the no is stored under that stamp. A reload replays the same press and
 * finds the no; a new press is a new way in, with the keep by default the
 * setting promises. The first cut (#253) remembered the no for the tab's
 * whole life, and a reader who deleted a page and then opened it again by
 * hand was refused a save nobody had declined (Michał's report,
 * 2026-09-05). A new tab was always a new way in, and keeps. Pressing Save
 * by hand takes an address off the list: that is a yes.
 */
const DECLINED_KEEPS = "reread:declined-keeps";

/**
 * The stamp of the press this page stands on (`ReaderSource.at`), or 0 when
 * it stands on no source - the list opened for its own sake, which renders
 * no live page and keeps nothing.
 */
let sourceAt = 0;

/**
 * The press this page stands on, written on the history entry it stands on:
 * this press is answered, and a load is not to answer it again (D400). The
 * press itself stays written down for the whole browser session
 * (`READER_SOURCE_KEY`), so a tab that loads again - a reload, or a phone
 * that had put the tab to sleep - finds it there as if it had just been
 * made: the highlights pressed an hour ago came up in place of the document
 * being read. A load that finds the press its entry has seen goes by the
 * tab's own history instead.
 *
 * A page read live out of another tab is the one answer that is not written
 * on its entry while it is on screen: the entry is not its own, and a reload
 * can only ask for the page again. It counts once anything else stands in
 * its place.
 *
 * On the entry and not in `sessionStorage`, where it first stood: Firefox
 * for Android brings a tab it had put to sleep back with its history and
 * without its `sessionStorage` (GeckoView's `SessionState`), and a tab put to
 * sleep is what this is for (D401). Only the stamp: what was read is never
 * written down.
 */
function pressAnswered() {
  if (sourceAt === 0 || pressSeen(history.state) === sourceAt) return;
  history.replaceState(withPress(history.state, sourceAt), "");
}

/** @returns {Set<string>} the addresses declined on this way in */
function declinedKeeps() {
  try {
    /** @type {unknown} */
    const stored = JSON.parse(sessionStorage.getItem(DECLINED_KEEPS) ?? "null");
    if (typeof stored !== "object" || stored === null) return new Set();
    const { at, urls } = /** @type {Record<string, unknown>} */ (stored);
    // Another press's declines are not this one's - and the array the first
    // cut wrote, a tab that lived across the update, reads as nobody's.
    if (at !== sourceAt || !Array.isArray(urls)) return new Set();
    return new Set(urls.filter((url) => typeof url === "string"));
  } catch {
    return new Set();
  }
}

/**
 * @param {string} url
 * @param {boolean} declined
 */
function setKeepDeclined(url, declined) {
  const urls = declinedKeeps();
  if (declined) urls.add(url);
  else urls.delete(url);
  try {
    sessionStorage.setItem(DECLINED_KEEPS, JSON.stringify({ at: sourceAt, urls: [...urls] }));
  } catch {
    // Storage that will not take it forgets the no; the keep is a default
    // the reader can undo again, not a loss.
  }
}

/**
 * The table of contents of the document on screen (D116/D117) - a book's
 * stored, whole-book list, an article's map read straight off its rendered
 * blocks, empty for a document without headings. For a long book without
 * headings it holds the book's places instead (D271, `bookPlaces`) - rows of
 * the same shape, told apart by `isPlace` where it matters. What the menu
 * row shows itself for and the dialog renders from; follows `shown` the way
 * the marks do.
 *
 * @type {import("../lib/book/toc.js").TocEntry[]}
 */
let docToc = [];

/**
 * The places of the books without headings opened in this tab (D271): one
 * row per stretch of the book, named by its first words. Built behind the
 * reading the first time such a book is opened here and kept until the tab
 * closes, so reading on into the next stretch finds the list at once.
 * Nothing of it is stored - an empty `toc` on the book's row keeps meaning
 * "scanned, no headings found". Keyed by `placesKey`, not by the id alone:
 * a backup imported over an open tab may put another cut under the same id.
 * An empty list is an answer too - a book with no words to name places by -
 * and is kept so the scan is not run again at every turn.
 *
 * @type {Map<string, import("../lib/book/toc.js").PlaceEntry[]>}
 */
const bookPlaces = new Map();

/**
 * Books whose places are being read in this page - the same one-at-a-time
 * guard the TOC scan has. Keyed like `bookPlaces`.
 *
 * @type {Set<string>}
 */
const placeScansRunning = new Set();

/**
 * The rendered blocks an article's TOC entries index into - the dissolved
 * walk, not `contentRoot().children`: Readability hands back the whole
 * article inside one wrapper `div` (kept by the sanitizer, a `div` may be
 * a paragraph), so the headings live a level or two down, and only the
 * walk that dissolves packaging sees them - the same `packableBlocks` the
 * book import runs before storing. Empty over a book, whose entries anchor
 * to stored top-level blocks instead; rebuilt with every render, so no
 * element here ever outlives the DOM it points into.
 *
 * @type {Element[]}
 */
let tocBlocks = [];

/**
 * Books whose TOC backfill is running in this page - one scan per book at a
 * time. A finished scan needs no memory here: the row it wrote is what stops
 * the next one, and a failed scan should indeed run again.
 *
 * @type {Set<string>}
 */
const tocScansRunning = new Set();

/**
 * Books whose words are being summed in this page (D226) - the same
 * one-at-a-time guard the TOC scan has, for the same reason.
 *
 * @type {Set<string>}
 */
const wordScansRunning = new Set();

/**
 * The rows the length pass (D226, `fillLengths`) has already tried on this
 * page: a row that could not be counted must not be tried again on every
 * refresh - and the refresh the pass makes when it is done lists the very
 * rows it just filled. Keyed the way the list keys its rows: an article's
 * address, a book's id.
 *
 * @type {Set<string>}
 */
const lengthsTried = new Set();

/** One pass at a time: the refresh at a pass's end starts none. */
let lengthPassRunning = false;

/**
 * How long a row of the length pass may wait for the page's quiet moment
 * before it goes anyway: long enough to stay out of a scroll's way, short
 * enough that a page never idle still fills its rows.
 */
const LENGTH_PASS_TIMEOUT = 1000;

/**
 * The mark the toolbar is about, while it shows (D107). Which one it is on
 * screen is said by the recall wash painted over it - `reread-active`, the
 * same registration the bubble uses, safe to borrow because the pen and the
 * bubble never stand at once (marker mode claims every tap).
 *
 * @type {import("../lib/reader/marks.js").Mark | null}
 */
let activeMark = null;

/**
 * The mark a handle drag is reshaping (D181), from the drag taking to its
 * end: painted by nothing while it lasts - the wet stroke stands in for it,
 * and a shrink could not show under its own dried paint - and rewritten to
 * the stroke's range when the drag ends. Apart from `activeMark`, which
 * stays what the toolbar is about throughout.
 *
 * @type {import("../lib/reader/marks.js").Mark | null}
 */
let reshaping = null;

/** The copy button's feedback standing down, if a copy just happened. */
/** @type {ReturnType<typeof setTimeout> | null} */
let copiedTimer = null;

/**
 * Which half of the list is showing. Starts on "to read" at every opening of
 * the page and is never stored (D-h): a remembered filter is hidden state that
 * makes the list look shorter than it is.
 *
 * @type {import("../lib/store/saved-article.js").SegmentValue}
 */
let segment = Segment.UNREAD;

/**
 * Which half of the section under the list is in view (D387), and whether
 * the reader has pressed anything in it since the page opened: until then
 * the section picks its half itself each time the list appears
 * (`openTransferTab`), after that it stands where it was left.
 *
 * @type {"import" | "export"}
 */
let transferTab = "import";
let transferTouched = false;

/**
 * What the filter box holds and which page of the result is in view. The
 * query is not the hidden state D-h forbids - the box shows it - and the page
 * clamps itself against the list on every render (`libraryView`), so a delete
 * or a narrowing filter can never leave a blank page on screen.
 */
let libraryQuery = "";
let libraryPage = 1;

/**
 * The list narrowed by tags (D332), and whether the drop-down that chooses
 * them stands open. They live as the search's words do (D306): a step back
 * from a document finds them as they were, a visit through a door named
 * for the list starts over, and nothing is kept between visits. A change
 * of tab keeps them - the tabs are two halves of one list.
 *
 * @type {import("./list-view.js").TagFilter}
 */
let libraryTags = NO_TAG_FILTER;
let tagPanelOpen = false;

/**
 * What the last refresh found about tags - the numbers for every tag, the
 * open tab's tags by use, the filter as it holds - kept so that the panel can be
 * opened, and searched by its field, without another read of the stores.
 *
 * @type {{
 *   facets: ReturnType<typeof import("./list-view.js").tagFacets>,
 *   common: string[],
 *   tags: import("./list-view.js").TagFilter,
 * } | null}
 */
let tagView = null;

/** The names on the drop-down's rows, in their order: where the focus goes back after a press. */
let panelNames = /** @type {string[]} */ ([]);

/**
 * Whether the search field was entered on this visit to the list (D315):
 * from then on the line with the box for the saved texts stands under it,
 * and it stays - a line that left again when the field lost the focus
 * would go from under the pointer on its way to the box. A visit that
 * opens the list from its top starts without it.
 */
let searchEntered = false;

/**
 * The selection over the list (D152): whether the rows wear boxes, and the
 * articles ticked so far - by address, across tabs, filters and pages, until
 * Done. Held in memory only: a selection is a moment's intent, not state to
 * outlive the page, and the box beside every row shows all of it.
 */
let picking = false;
/** @type {Set<string>} */
let picked = new Set();

/**
 * Whether the ticked documents are being deleted (D313): the bar's Delete
 * waits for as long, so a third press cannot start the walk again.
 */
let pickDeleting = false;

/**
 * How far down the list the window stood when the reader left it for a
 * document or the highlights (D313), for the step back to return to: a list
 * of fifty rows left at the fortieth used to come back at its first, and
 * the place was found again by hand. Held in the page's memory only and
 * spent on the way back; a door named for the list (`leaveToList`) opens
 * the list from its top, as it always did.
 */
let listPlace = 0;

/** Whether a document has been on screen since the list last was: back at the list, what was read may be sent (D406). */
let documentLeft = false;

/**
 * What the last refresh read, kept so a tick can redraw the selection's
 * furniture and the export buttons without reading the stores again - and
 * without rebuilding the rows, which would take the focus off the box just
 * pressed and flash the whole list on e-ink.
 *
 * `bookRows` are every book's light rows, whichever tab, for the box that
 * offers them to the backup (D218) - a backup is everything - and for the
 * selection's export, which takes the ticked ones among them. `sort` is the
 * order the rows stand in, which their lines follow (`rowSays`).
 *
 * @type {{
 *   selectable: string[],
 *   metas: SavedMeta[],
 *   bookRows: import("../lib/store/book.js").BookMeta[],
 *   sort: import("../lib/config.js").LibrarySort,
 * }}
 */
let libraryShown = { selectable: [], metas: [], bookRows: [], sort: DEFAULTS.librarySort };

/**
 * The highlights page, while it is the view (D108) - null otherwise, the
 * same way `shown` is null off the documents. `scope` narrows the quotes to
 * one document's; null shows everybody's.
 *
 * @type {{ scope: string | null } | null}
 */
let marksShown = null;

/**
 * The highlights page's filter box and page, the reading list's pair
 * repeated - and kept across a Back from a quote's article, so the browse
 * (open a quote, step back, take the next) does not retype its search.
 * A visit through the menu starts both fresh.
 */
let marksQuery = "";
let marksPage = 1;

/**
 * The rows on screen, exactly as rendered - the press handlers' lookup:
 * a row's buttons carry an index into this list rather than dressing the
 * DOM in offsets.
 *
 * @type {import("./marks-list.js").MarkRow[]}
 */
let marksOnScreen = [];

/**
 * The scoped document's title and note as the last refresh read them
 * (D282), for the note act on its page: the dialog opens over the title,
 * holding the note as it stands. Both undefined on the global visit, and
 * for a document the lists no longer name.
 *
 * @type {{ title: string, note: string | undefined } | undefined}
 */
let marksScopeDoc;

/**
 * The quote on its way out loud, by the mark's own name - the saved-phrases
 * page's rule repeated: pressing that row's speaker again stops it, any
 * other row's simply speaks (the engine replaces what was playing). Cleared
 * when the voice rests (the watch below), so a stale name never answers for
 * the engine.
 *
 * @type {string | null}
 */
let soundingMark = null;

/**
 * That row's speaker, painted with the voice's standing (D287): busy while
 * the voice is being prepared, pressed while it speaks. The token `speak` is
 * handed, so that the watch tells a row's press from the bubble's on this
 * page - whichever takes the voice, the other's button rests.
 *
 * @type {HTMLButtonElement | null}
 */
let soundingButton = null;

watchSpeech((phase, owner) => {
  if (soundingButton === null) return;
  const ours = owner === soundingButton;
  reflectSpeech(soundingButton, ours ? phase : "idle");
  if (!ours || phase === "idle") {
    soundingButton = null;
    soundingMark = null;
  }
});

/**
 * Whether a walk back to the list is in progress (the menu's list row over
 * stacked entries): popstate keeps stepping while the entries are this
 * page's own, and shows the list on the first one that is not.
 */
let unwindToList = false;

/**
 * Counts the times the view changed. An async entry takes the current count
 * and stops itself when the count has moved on - a slow `read-page` must not
 * replace the saved article somebody has meanwhile opened.
 */
let epoch = 0;

/**
 * The settings as they stand. Held rather than read at every press because
 * reading aloud (D87) asks three questions of them - which voice, how fast,
 * which language - at every button and every article, and a round trip to
 * storage for each would buy nothing: the storage listener below already keeps
 * this current, in this tab and from any other.
 *
 * @type {import("../lib/config.js").Config}
 */
let settings = DEFAULTS;

/**
 * The file waiting for the reader's yes: its name, its articles as parsed,
 * and how many entries were not articles at all. State rather than DOM for
 * the same reason the saved-phrases page keeps its offer as state - a list
 * refresh must not eat it.
 *
 * A `.zip` backup (D145) keeps its bytes here too, with the pictures each
 * article names and what they come to: the pictures are read out of the
 * archive only for the articles the import actually adds, after the
 * consent, one entry at a time.
 *
 * @type {{
 *   name: string,
 *   articles: import("../lib/store/saved-article.js").SavedArticle[],
 *   invalid: number,
 *   pictures?: { bytes: Uint8Array, refs: Map<string, PictureRef[]>, account: { count: number, bytes: number } },
 * } | null}
 */
let pendingImport = null;

/**
 * The backup of everything a picked file turned out to be (D213), waiting
 * for the reader's yes: each part parsed by its own reader, and what of it
 * the library already holds where the offer can say so. The old files come
 * here too - a highlights `.json` as a backup with one part; the list's own
 * `.json` and `.zip` keep their offer above. State rather than DOM, the
 * articles' offer's own reason. And so does the copy another device of the
 * reader's sent to their server (D365): the same parts under the same
 * rules, with `cloud` beside them - its documents' texts are on the server.
 *
 * @type {{
 *   name: string,
 *   manifest: import("../lib/store/backup-file.js").BackupManifest | null,
 *   articles: import("../lib/store/articles-file.js").FileArticle[],
 *   newArticles: { title: string, hostname: string }[],
 *   invalid: number,
 *   pictures?: { bytes: Uint8Array, refs: Map<string, PictureRef[]>, account: { count: number, bytes: number } },
 *   phrases: import("../lib/protocol.js").RestoreRow[],
 *   highlights: import("../lib/store/marks-copy.js").CopyDoc[],
 *   settings: import("../lib/config.js").ConfigPatch | null,
 *   settingsTicked: boolean,
 *   removed: import("../lib/store/removed.js").Removal[],
 *   progress: {
 *     books: import("../lib/store/progress-file.js").BookProgress[],
 *     documents: number,
 *     tagged: number,
 *     titled: number,
 *     learned: number,
 *     relearned: number,
 *     meanings: number,
 *     marks: number,
 *     docNotes: number,
 *     removing: import("../lib/store/removed.js").HeldDoc[],
 *     staying: import("../lib/store/removed.js").HeldDoc[],
 *     leftOut: number,
 *     removingMarks: { docId: string, key: string, title: string, within: string }[],
 *     leftOutMarks: number,
 *     removingPhrases: { key: string, title: string, meanings: string[] }[],
 *     leftOutPhrases: number,
 *   } | null,
 *   books: {
 *     rows: import("../lib/store/books-file.js").FileBook[],
 *     plan: { toAdd: import("../lib/store/books-file.js").FileBook[], skipped: number },
 *     account: { count: number, bytes: number },
 *     bytes: Uint8Array,
 *   } | null,
 *   cloud?: {
 *     copy: import("./cloud-contents.js").CloudState,
 *     turn: import("./cloud-receive.js").Turn,
 *     news: import("./cloud-receive.js").CloudNews,
 *     waiting: string[],
 *     settle: (ending: import("./cloud-receive.js").Ending) => void,
 *   },
 * } | null}
 */
let pendingBackup = null;

/** How many titles a report quotes inside a sentence (`titleSample`). */
const SAMPLE_TITLES = 3;

/**
 * The mark the notice's act would take out - the one the landing could not
 * paint (D151) - and null under every other sentence.
 *
 * @type {import("../lib/reader/marks.js").Mark | null}
 */
let noticeMark = null;

/**
 * What the notice stands for when it is not a mark's removal: the way
 * back to scrolling under the word about pages (D279), the way back to
 * the reading under the word about a picture's place (D319), the word
 * about pictures (D321) - which has no button, only its close - the pair
 * this text's language calls for (D324), the progress of a pair being
 * fetched (D326) - whose button stops it - the pair a document's own answer
 * made the reader take by itself (D327), with the way back, the word about
 * ordinary pages after the first pair (D329), the word about the reading
 * list (D335) - no button either - the word about syncing (D381), whose
 * button leads to its settings, what came from the reader's cloud by itself
 * (D407), the deletions there that wait for an answer, whose button leads to
 * the page that asks, or nothing.
 *
 * @type {"layout" | "place" | "pictures" | "pair" | "pair-back" | "install" | "pages" | "list" | "cloud" | "came" | "deletions" | null}
 */
let noticeOffer = null;

/** Whether the stored settings have arrived - before that, `settings` is the defaults and says nothing about this profile. */
let settingsAdopted = false;

/**
 * Whether the text on screen has had a word of the reader's own said over
 * it - the word about pages (D279) or the word about pictures (D321). One a
 * text: a profile that has answered neither hears them over two texts,
 * never one after the other over the same lines, and a word that a sentence
 * about something gone wrong took the place of waits for the next text
 * instead of coming back in the middle of this one. Cleared as a text
 * stands up.
 */
let wordSaid = false;

/**
 * How many pictures of its own the document on screen shows - the number
 * the menu's "Pictures (N)" row wears (D319), kept from the row's last
 * drawing (`refreshPicturesRow`) for the word about pictures, which names
 * that row as it stands.
 */
let picturesLooked = 0;

/**
 * @param {string} text
 */
function showNotice(text) {
  if (notice === null || noticeText === null) return;
  noticeText.textContent = text;
  offerMarkRemoval(null);
  // Whatever stood here leaves with its offer: a sentence about a failed
  // write matters more than the word about pages, which comes back with the
  // next text while it is still owed an answer.
  const pairWord = noticeOffer === "pair";
  noticeOffer = null;
  readingBefore = null;
  notice.hidden = false;
  // The book's own line stood back for the word about the pair (D324).
  if (pairWord) showBookNote(notedBook);
}

function hideNotice() {
  if (notice === null) return;
  notice.hidden = true;
  const pairWord = noticeOffer === "pair";
  noticeOffer = null;
  readingBefore = null;
  offerMarkRemoval(null);
  if (pairWord) showBookNote(notedBook);
}

/**
 * The word about pages (D279), said over a text while nobody has chosen a
 * layout: the text is read by pages - the default - and a reader who has
 * always scrolled is told so where they are reading, with the way back one
 * press away. The button stores `scroll`; closing the notice stores `paged`
 * - an answer either way, so the word is said until it is answered and
 * never after. A layout picked in the Aa panel, here or in another tab, is
 * an answer too (`adoptConfig`). Nothing else is stored: the question is
 * open exactly as long as the setting says nobody chose.
 *
 * Never over another sentence - a notice that stands is about something that
 * went wrong - and never before the stored settings are in: until then
 * `settings` is the defaults, whose `null` is nobody's answer in particular.
 */
function offerScrollLayout() {
  if (notice === null || noticeText === null || noticeAct === null) return;
  if (!settingsAdopted || settings.reader.layout !== null) return;
  if (article === null || article.hidden || !notice.hidden) return;
  noticeText.textContent = t("reader_layout_notice");
  offerMarkRemoval(null);
  noticeOffer = "layout";
  const label = t("reader_layout_scroll");
  noticeAct.removeAttribute("data-label");
  noticeAct.removeAttribute("data-title");
  noticeAct.style.removeProperty("min-width");
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
  noticeAct.hidden = false;
  wordSaid = true;
  notice.hidden = false;
}

/**
 * The answer to the word about pages, stored the way the Aa panel stores a
 * layout. A write that fails leaves the question open, and the word comes
 * back with the next text.
 *
 * @param {"scroll" | "paged"} layout
 */
async function answerLayout(layout) {
  try {
    adoptConfig(await writeConfig({ reader: { layout } }));
  } catch {
    // Nothing to say: the layout in force is still the one on screen.
  }
}

/**
 * The word about pictures (D321), said once over a text that shows pictures
 * of its own while nobody has chosen how pictures stand: the Aa panel's
 * Pictures row (D318) and the menu's look through a document's pictures
 * (D319) sit where a reader who set the page up once never goes again, and
 * a text that turns a page for every picture is the place to say they
 * exist. The word about pages' manner throughout (`offerScrollLayout`): the
 * setting itself says the word is owed - `null`, nobody's choice - closing
 * it stores the pictures as they stand, a press on the row here or in
 * another tab is an answer too (`adoptConfig`), and nothing else is stored.
 *
 * It has no button: nothing changed on the screen that a press could take
 * back, and a press that made the pictures small would choose one of two
 * rows for the reader. The sentence names the panel's row and the menu's
 * by the catalogue's own words, the menu's with the count it wears.
 *
 * Only over a document the menu offers that look for - the same count, so
 * the row the sentence names is there - only once the question about pages
 * has its answer, and never over a text that has had a word already
 * (`wordSaid`). Asked as the document's rows are drawn (`refreshActions`),
 * which an opening does before it lands on the reading position: the
 * notice is part of the chrome the landing measures.
 */
function offerPicturesWord() {
  if (notice === null || noticeText === null || noticeAct === null) return;
  if (!settingsAdopted || settings.reader.pictures !== null || settings.reader.layout === null) return;
  if (wordSaid || article === null || article.hidden || !notice.hidden) return;
  if (picturesRowOf === null || picturesRowOf.target !== shown || picturesLooked === 0) return;
  noticeText.textContent = t("reader_pictures_notice", picturesLooked.toLocaleString());
  offerMarkRemoval(null);
  noticeOffer = "pictures";
  wordSaid = true;
  notice.hidden = false;
}

/**
 * How many documents the reading list holds, by its last drawing: the word
 * about the list is for a list that has an order to speak of.
 */
let listDocuments = 0;

/**
 * The word about the reading list (D335), said once over the list of a
 * profile that knew the list before its order changed: it stood by the day
 * a document was saved and stands, since D330, by what was opened or added
 * last, with the order to choose over it - and documents can have tags
 * (D331), added under an open document's title (D334). News of a change,
 * said where the change is seen; a profile that starts with this version
 * is never told (the background answers for it at install).
 *
 * The setting says whether the word is owed (`libraryWordSaid`), closing it
 * is the answer, stored, and a close in another tab takes it away here
 * (`adoptConfig`). No button: nothing changed that a press could take back.
 * Only over the list, with two documents or more - one document has no
 * order - never over another sentence, and never before the stored settings
 * are in. It leaves with the list (`enterView`) and comes back with it
 * until it is closed.
 */
function offerListWord() {
  if (notice === null || noticeText === null) return;
  if (!settingsAdopted || settings.libraryWordSaid) return;
  if (document.body.dataset["view"] !== "list" || !notice.hidden) return;
  if (listDocuments < 2) return;
  noticeText.textContent = t("reader_list_notice");
  offerMarkRemoval(null);
  noticeOffer = "list";
  listWordSaid = true;
  notice.hidden = false;
}

/**
 * The answer a close gives the word about the list: it has been said. A
 * write that fails leaves it owed, and it comes back with the next visit
 * to the list.
 */
async function answerListWord() {
  try {
    adoptConfig(await writeConfig({ libraryWordSaid: true }));
  } catch {
    // Nothing to say: the list stands as it stood.
  }
}

/** Whether this device is connected to a cloud - null until it has been asked, and for good in a private window. @type {boolean | null} */
let cloudHere = null;

/**
 * Whether the list has had a word of its own said over it since it came on
 * screen: one a visit, so closing the word about the list (D335) does not
 * bring the word about syncing up in its place.
 */
let listWordSaid = false;

/**
 * The word about syncing through the reader's own cloud (D381), said once
 * over the list of a profile from before there was any: the feature sits in
 * the settings, where a reader who set re/read up once does not go again
 * (Michał's rule of 2026-11-30: news a reader should have is said once,
 * where they are). The sentence names what matters to a reader of a tool
 * that promised no cloud: the cloud is theirs, only a press sends anything,
 * and nothing goes to re/read's authors. The button leads to the settings.
 *
 * The terms of the word about the list (`offerListWord`), and three more:
 * a list with a document in it, a device known to have no connection, and
 * no other word said over the list during this visit. Closing it, its
 * button and connecting (`options/cloud-copy.js`) each store the answer.
 */
function offerCloudWord() {
  if (notice === null || noticeText === null || noticeAct === null) return;
  if (!settingsAdopted || settings.cloudWordSaid || cloudHere !== false) return;
  if (document.body.dataset["view"] !== "list" || !notice.hidden) return;
  if (listDocuments === 0 || listWordSaid) return;
  noticeText.textContent = t("reader_cloud_notice");
  offerMarkRemoval(null);
  noticeOffer = "cloud";
  listWordSaid = true;
  const label = t("options_cloud_setup");
  noticeAct.removeAttribute("data-label");
  noticeAct.removeAttribute("data-title");
  noticeAct.style.removeProperty("min-width");
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
  noticeAct.hidden = false;
  notice.hidden = false;
}

/**
 * What a download that nobody asked for has done (D407), said once over the
 * list: deletions that wait for the reader, with the way to them, and
 * otherwise what is new - never both, for a notice says one thing, and the
 * new documents stand in the list. Nothing when only places and dates have
 * moved, and nothing over another sentence or another view: the page of the
 * sync keeps the day and the number of what waits.
 *
 * @param {import("./cloud-receive.js").Brought} brought
 * @param {boolean} asks
 */
function cloudCame(brought, asks) {
  if (notice === null || document.body.dataset["view"] !== "list") return;
  const standing = noticeOffer === "came" || noticeOffer === "deletions";
  if (!notice.hidden && !standing) return;
  const text = asks ? t("reader_cloud_deletions_notice") : broughtSaid(brought);
  if (text === null) return;
  showNotice(text);
  noticeOffer = asks ? "deletions" : "came";
  listWordSaid = true;
  if (!asks || noticeAct === null) return;
  const label = t("reader_cloud_open");
  noticeAct.removeAttribute("data-label");
  noticeAct.removeAttribute("data-title");
  noticeAct.style.removeProperty("min-width");
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
  noticeAct.hidden = false;
}

/**
 * Whether this device has a connection, as `cloud-copy.js` has just read it:
 * at the page's start, and when it is connected in the settings of another
 * tab - the word then leaves, its news being old.
 *
 * @param {boolean} connected
 */
function cloudKnown(connected) {
  cloudHere = connected;
  if (noticeOffer === "cloud" && connected) hideNotice();
  else offerCloudWord();
}

/** The answer to the word about syncing, on the terms of `answerListWord`. */
async function answerCloudWord() {
  try {
    adoptConfig(await writeConfig({ cloudWordSaid: true }));
  } catch {
    // Nothing to say: it is owed still, and comes with the next visit.
  }
}

/**
 * Which platform this is (`platformOs`), for the word about ordinary pages:
 * "" until the answer is in, and for good where there is none - the word is
 * then never owed.
 */
let platform = "";

/**
 * Whether the word about ordinary pages (D329) is owed: the first language
 * pair appeared while this page was open, and with it ordinary pages went
 * from offering the reader to translating in place (`pagesChanged`). Kept
 * in this page's memory and nowhere else - the word is news of a change,
 * and a page opened later has seen none.
 */
let pagesOwed = false;

/**
 * The word about ordinary pages (D329, `lib/reader/pages-word.js` holds the
 * rule): said once, here, because the reader is where the first pair is
 * most often fetched (D326) and nothing else tells a reader that the pages
 * they select text on have changed with it. The sentence says what changed
 * and names the switch by the catalogue's own words, in both places it can
 * be found later (Michał, 2026-12-12); the button turns the switch on now.
 *
 * Only over a text, never over another sentence, and - like the progress of
 * a fetch - only in a calm moment (`installMaySpeak`): the notice moves the
 * text, and the bubble that fetched the pair is showing its first
 * translation right then. Closing it stores nothing: the pages stay on the
 * platform's default, which is what they are on.
 */
function offerPagesWord() {
  if (!pagesOwed || notice === null || noticeText === null || noticeAct === null) return;
  if (article === null || article.hidden || !notice.hidden) return;
  if (!installMaySpeak()) {
    awaitInstallCalm();
    return;
  }
  const label = t("reader_pages_only");
  noticeText.textContent = t("reader_pages_notice", [label, t("options_reader_only")]);
  offerMarkRemoval(null);
  noticeOffer = "pages";
  readingBefore = null;
  noticeAct.removeAttribute("data-label");
  noticeAct.removeAttribute("data-title");
  noticeAct.style.removeProperty("min-width");
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
  noticeAct.hidden = false;
  notice.hidden = false;
}

/**
 * The press on the word's button: the switch the sentence names, turned on
 * the way the popup turns it on. A write that fails leaves the word owed,
 * and it is said again in the next calm moment.
 */
async function keepPagesToReader() {
  try {
    adoptConfig(await writeConfig({ readerOnly: true }));
  } catch {
    pagesOwed = true;
    awaitInstallCalm();
  }
}

/**
 * The answer a close gives the word about pictures: the pictures as they
 * stand, stored as the hand's own choice - the way closing the word about
 * pages stores the pages. A write that fails leaves the word owed, and it
 * comes back with the next text that shows pictures.
 */
async function answerPictures() {
  try {
    adoptConfig(await writeConfig({ reader: { pictures: effectivePictures(settings.reader) } }));
  } catch {
    // Nothing to say: the pictures stand as they stood.
  }
}

/**
 * The act under the notice's sentence (D151, Michał's smoke: a sentence
 * stuck over the text with nothing to do about it): the highlight the page
 * no longer reads, taken out right here - the reader was just told it
 * cannot be shown, and the trash for it stood a trip away on the highlights
 * page. Null takes the act off: every other sentence, and the notice
 * leaving. Armed like every Delete of this page (`armDelete`), and back to
 * its own words on the way down - the document-wide act's road, through
 * `data-label`. The quote is the title the armed question names.
 *
 * @param {import("../lib/reader/marks.js").Mark | null} mark
 */
function offerMarkRemoval(mark) {
  noticeMark = mark;
  if (noticeAct === null) return;
  if (noticeAct.hasAttribute("data-armed")) disarmDelete();
  noticeAct.hidden = mark === null;
  if (mark === null) return;
  const label = t("marker_delete");
  noticeAct.setAttribute("data-label", label);
  noticeAct.setAttribute("data-title", mark.text);
  noticeAct.style.removeProperty("min-width");
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
}

/**
 * The confirmed press on the notice's act: the mark leaves the document's
 * list and the database, and the sentence leaves with it - there is nothing
 * left to say. Matched by position, `deleteMarkRow`'s way, because the
 * object the landing held may have been replaced under it by a later edit
 * of the list. Optimistic like the toolbar's own Delete, rolled back when
 * the write fails, the failure standing where the sentence stood.
 */
async function removeNoticeMark() {
  const target = shown;
  const mark = noticeMark;
  hideNotice();
  if (target === null || mark === null) return;
  const before = docMarks;
  docMarks = docMarks.filter((one) => compareMarks(one, mark) !== 0);
  if (docMarks.length === before.length) return;
  repaintMarks();
  try {
    await putMarks(target.url, docMarks, Date.now());
  } catch {
    if (shown !== target) return;
    docMarks = before;
    repaintMarks();
    showNotice(t("reader_list_write_failed"));
  }
}

/**
 * Whether an import is writing right now. The one lock of the offer: a
 * second press, or a second file, waits for the report of the first.
 */
let importBusy = false;

/**
 * The offer's frame while its import writes, and back: the press is
 * answered on the button itself - its word changes and it stops taking
 * presses - the bar and the line appear under it, and everything that
 * could start a second import or change this one waits. Cancel leaves the
 * row instead of greying: what is written stays written, so a Cancel that
 * could only hide the frame over an import that goes on would lie (it did
 * exactly that until 2026-11-12, and a second import was then started on
 * top of the first).
 *
 * @param {boolean} busy
 * @param {boolean} [cloud] whether what is being written is a download (D365): the frame and the
 *   bar are not on this page then, so the grey Import says what it waits for (D371)
 */
function setImportBusy(busy, cloud = false) {
  importBusy = busy;
  if (importWaits !== null) importWaits.hidden = !busy || !cloud;
  if (importConfirm !== null) {
    if (busy) importConfirm.setAttribute("aria-busy", "true");
    else importConfirm.removeAttribute("aria-busy");
  }
  if (importRun !== null) {
    importRun.disabled = busy;
    importRun.textContent = busy ? t("action_importing") : t("action_import");
  }
  if (importCancel !== null) importCancel.hidden = busy;
  if (importSettings !== null) importSettings.disabled = busy;
  if (importReadingProgress !== null) importReadingProgress.disabled = busy;
  if (importButton instanceof HTMLButtonElement) importButton.disabled = busy;
  if (importProgress !== null) importProgress.hidden = !busy;
  followCloudCopy();
  // The first line, until a part begins: the file is laid against the
  // library before anything is written, and that takes its own while.
  if (busy) paintImportProgress(0, t("reader_import_progress_preparing"));
}

/**
 * The meter's paint: the bar and the line together, so the two never say
 * different things.
 *
 * @param {number} fraction
 * @param {string} label
 */
function paintImportProgress(fraction, label) {
  if (importBar !== null) importBar.value = fraction;
  if (importStage !== null) importStage.textContent = label;
}

/**
 * The transfer section while one of its exports writes, and back - the
 * import's manner (`setImportBusy`): the press is answered on the pressed
 * button itself, whose word changes (`renderExportControls`), the three
 * export buttons stop taking presses, the boxes that decide what goes into
 * the file wait - the file is already being written by what they said at
 * the press - and the bar and the line appear under the buttons. There is
 * no stop: an export writes nothing to the databases, and closing the page
 * ends it with no file.
 *
 * @param {typeof exportBusy} which
 */
function setExportBusy(which) {
  exportBusy = which;
  renderExportControls();
  if (exportPictures !== null) exportPictures.disabled = which !== null;
  if (exportBooks !== null) exportBooks.disabled = which !== null;
  if (exportProgress !== null) exportProgress.hidden = which === null;
  // The first line, until a part begins: everything is read from the
  // databases before the first entry, and that takes its own while.
  if (which !== null) paintExportProgress(0, t("reader_export_progress_preparing"));
}

/**
 * The export meter's paint: the bar and the line together, so the two
 * never say different things.
 *
 * @param {number} fraction
 * @param {string} label
 */
function paintExportProgress(fraction, label) {
  if (exportBar !== null) exportBar.value = fraction;
  if (exportStage !== null) exportStage.textContent = label;
}

/**
 * Resolves once the browser has had a frame to show what was just written
 * to the page. The import's long stretches are synchronous - an archive
 * entry inflated, a book's text parsed - and so are the export's - the
 * articles' entry deflated, a book's text written - and a line set right
 * before one would otherwise appear only after it. The timer is for a tab
 * that is not showing: it gets no frames, and the work must not wait for
 * one.
 *
 * @returns {Promise<void>}
 */
function nextPaint() {
  return new Promise((resolve) => {
    const late = setTimeout(resolve, 100);
    requestAnimationFrame(() => {
      setTimeout(() => {
        clearTimeout(late);
        resolve();
      }, 0);
    });
  });
}

/**
 * The import's own status line, under its own button - an import report
 * in the top notice would be an answer far from its question.
 *
 * @param {string} text
 * @param {"error"} [tone]
 */
function transferStatus(text, tone) {
  if (transferLine === null) return;
  transferLine.textContent = text;
  if (tone === undefined) delete transferLine.dataset["tone"];
  else transferLine.dataset["tone"] = tone;
}

/**
 * The export's line, in the export's tab (D387): what a file holds, or why
 * there is none, said under the button that was pressed. One line served
 * both while the two buttons stood side by side.
 *
 * @param {string} text
 * @param {"error"} [tone]
 */
function exportStatus(text, tone) {
  if (exportLine === null) return;
  exportLine.textContent = text;
  if (tone === undefined) delete exportLine.dataset["tone"];
  else exportLine.dataset["tone"] = tone;
}

/**
 * The line under the notes export - its own, so a report about the .md
 * never stands under the backup's buttons, nor the other way round (D153).
 *
 * @param {string} text
 * @param {"error"} [tone]
 */
function marksNotesStatus(text, tone) {
  if (marksNotesLine === null) return;
  marksNotesLine.textContent = text;
  if (tone === undefined) delete marksNotesLine.dataset["tone"];
  else marksNotesLine.dataset["tone"] = tone;
}

/**
 * Readability resolves relative links against the document's base URL, and a
 * document parsed here has ours - so without this every link in the article
 * would point inside the extension.
 *
 * A page that declares its own `<base>` keeps it, because that is what its own
 * links were written against; it only gets made absolute, since a relative base
 * would resolve against us just the same.
 *
 * @param {Document} doc
 * @param {string} url
 */
function setBase(doc, url) {
  const existing = doc.querySelector("base[href]");
  if (existing !== null) {
    try {
      existing.setAttribute("href", new URL(existing.getAttribute("href") ?? "", url).href);
      return;
    } catch {
      // An unparseable base is worth less than the address the page came from.
      existing.remove();
    }
  }

  const base = doc.createElement("base");
  base.setAttribute("href", url);
  doc.head.prepend(base);
}

/**
 * Puts one article on screen - the tail both origins share. The source element
 * holds parsed markup that has not been through the allowed list yet: the
 * rebuild happens here, unconditionally, which is what lets the saved path
 * hand over stored markup without vouching for it.
 *
 * @param {{
 *   origin: "live" | "saved" | "book",
 *   url: string,
 *   title: string,
 *   credit: import("../lib/store/credit.js").Credit,
 *   dir: string | null,
 *   lang: string | null,
 *   link: string | null,
 *   segment?: { index: number, count: number },
 *   words?: number | null,
 *   source: Element,
 *   pictures?: import("../lib/reader/article.js").Pictures,
 *   answer?: import("../lib/store/pair-answer.js").PairAnswer | null,
 * }} piece
 *   `url` is the document's name in the database (a book's id included);
 *   `link` is the address worth offering as "Open the original", which a
 *   book does not have; `pictures` is how the saved pictures are shown
 *   (D145, and a book's, D183) - absent, the text keeps its pictures'
 *   addresses and shows none; `answer` is what the document's row holds
 *   about the language pair (D327), which a live page's opener cannot know; `segment` is the stretch of a book on screen
 *   and `words` the whole book's length, null while it is not known (D270).
 */
function renderArticle(piece) {
  if (article === null || contentElement === null || titleElement === null) return;
  epoch += 1;
  // The save a scroll had put off is about the article still on screen, and
  // its blocks are about to be replaced - measured now or never.
  flushPosition();
  // Whatever was being read aloud was this element's previous contents, and
  // they are about to be replaced: the voice stops here rather than reading a
  // sentence of one article into another (D87). A quote a row's speaker was
  // reading goes the same way - its page is leaving the screen. The one
  // render that does not end the reading is the one the voice asked for by
  // reading a stretch of a long book to its end (D274): its bar stands
  // through it, and the voice reads on once the text has landed.
  const carried =
    voiceCarry !== null &&
    piece.origin === "book" &&
    piece.url === voiceCarry.url &&
    piece.segment?.index === voiceCarry.index;
  forgetReading(carried);
  stopMarkSpeech();
  // The column breathes with the text size only under an article (see the
  // measure rules in reader.css); the attribute is which rule applies, and
  // the room changing takes an open panel down with it (D253). The render
  // the voice asked for changes no room - the same book stays on screen -
  // and nobody pressed anything: a sheet open under the listener's hand
  // (the reading speed lives in one) is not taken away from it.
  if (!carried) enterView("doc");
  // A different document never inherits the pen (D106) or the other one's
  // search (D119): both survive only a book turning its own parts - a
  // search's hits are the whole book's. The active mark and the paint go
  // either way - they stood over blocks about to be replaced - and the marks
  // themselves are the opener's to reload once the new blocks stand.
  if (shown === null || shown.url !== piece.url) {
    setMarker(false);
    resetDocSearch();
  }
  deselectMark();
  docMarks = [];
  clearMarkPaint();
  clearSearchWash();
  showNoteBadges();
  // The book dressing is put on by `openBook` after this returns; every
  // other road through here takes it off. The dialogs too: a Back can land
  // here with one still standing over a document that is leaving.
  showSegmentNav(null);
  showBookNote(null);
  closeTocDialog();
  closeDocSearch();
  // Before the addresses below are given back: the picture shown over the
  // window (D318) is one of them.
  closePicture();
  // A save of pictures belongs to the article it was pressed on (D145): a
  // different document on screen is the stop. The pictures shown so far
  // were reached through addresses of this page's making, given back now
  // that nothing on screen will ask for them.
  if (picturesTask !== null && picturesTask.url !== piece.url) picturesTask.controller.abort();
  for (const address of shownPictures) URL.revokeObjectURL(address);
  shownPictures = [];
  // Which rows the text on screen shows is the opener's to say again
  // (`openBook`), and where a book's pictures stand is that book's alone.
  shownBookRows = new Map();
  if (bookPicturePlaces !== null && bookPicturePlaces.url !== piece.url) bookPicturePlaces = null;

  const rebuilt = buildArticle(piece.source, document, {
    // A book came from no address (D230): a link its text kept - a Markdown
    // text's - stands when absolute and goes when relative, and its id,
    // which is no URL, is not asked to resolve anything.
    baseUrl: piece.origin === "book" ? NO_BASE : piece.url,
    pictures: piece.pictures ?? true,
    // A book's pictures are addressed inside its archive (D183), and the
    // stored address is whole already - resolved against the root.
    ...(piece.origin === "book" ? { archive: "" } : {}),
  });

  titleElement.textContent = piece.title;
  if (bylineElement !== null) {
    const names = creditNames(piece.credit);
    bylineElement.textContent = names.join(" - ");
    bylineElement.hidden = names.length === 0;
  }
  // A book wears its head once, at its beginning (D270, `bookFrame`): the
  // title, the author and the length over every stretch - sixty-three times
  // in a long novel - took half of a phone's page each time, and said of a
  // piece of housekeeping that it was a chapter. Past the beginning the text
  // simply goes on: the stylesheet reads the attribute and takes the title
  // block away. Absent over an article.
  const place = piece.origin === "book" && piece.segment !== undefined ? bookFrame(piece.segment) : null;
  if (place === null) article.removeAttribute("data-book-place");
  else article.setAttribute("data-book-place", place.head ? "start" : "within");
  // Where the title is not shown the article is named by it, so a screen
  // reader landing in the middle of a book still hears which one.
  if (place !== null && !place.head) article.setAttribute("aria-label", piece.title);
  else article.removeAttribute("aria-label");
  // The length the head states: a book's own, whole (null until counted);
  // undefined over everything else, whose length is the text on screen.
  wholeBookWords = piece.origin === "book" ? (piece.words ?? null) : undefined;
  // The pictures line (D231) waits for the database's say like the action
  // rows do: the offer of the document just left must not stand over this one.
  if (picturesOffer !== null) picturesOffer.hidden = true;
  // So does the note under the title (D284): the note of the document just
  // left is not this one's. Nor are its tags (D331).
  if (docNoteLine !== null) docNoteLine.hidden = true;
  if (docTagsLine !== null) docTagsLine.hidden = true;

  // The direction and language of the article, not of the extension: a page in
  // Arabic has to lay out as one, and `lang` is what a spell checker and a
  // screen reader go by. Cleared between articles - the previous article's
  // direction must not outlive it.
  if (piece.dir !== null) article.setAttribute("dir", piece.dir);
  else article.removeAttribute("dir");
  if (piece.lang !== null) article.setAttribute("lang", piece.lang);
  else article.removeAttribute("lang");

  contentElement.replaceChildren(rebuilt);
  // The document's own map (D117), read off the blocks that just stood up.
  // A book's is the stored, whole-book list instead - `openBook` puts it on
  // right after this returns, the way it dresses everything else book-shaped.
  if (piece.origin === "book") {
    tocBlocks = [];
    docToc = [];
  } else {
    docToc = articleToc();
  }
  updateTocButtons();
  applyLinkStops(settings.reader.links);
  applyPictureStops(effectivePictures(settings.reader));
  // The footnote marks of the text that just stood up - and whatever note
  // was open belonged to the text that just left.
  hideNotePopover();
  applyNoteMarks(piece.origin === "book" ? { id: piece.url, parts: piece.segment?.count ?? 1 } : null);
  if (library !== null) library.hidden = true;
  if (marksSection !== null) marksSection.hidden = true;
  marksShown = null;
  article.hidden = false;
  // A text that stands up may be given one word of the reader's own - the
  // one about pages here, the one about pictures once its rows are drawn.
  wordSaid = false;
  hideNotice();
  // The word about pages, while it is owed an answer (D279).
  offerScrollLayout();
  // And the pair this text's language calls for (D324), wherever in the
  // text the reading stands. `shown` still names the text that left - the
  // opener sets it once this returns - so the word keeps the name itself.
  standPairWord(piece.url, piece.origin, piece.answer ?? null);
  offerPairWord();
  // And the word about ordinary pages, if a pair arrived while another
  // room was on screen (D329).
  offerPagesWord();

  // The learning side back on the article, if a view moved it elsewhere
  // (D109), and the underlines found again now that there is different text
  // under the ground. Nothing is asked of storage: the vocabulary did not
  // change, only what it can be found in.
  // The header's facts (D226): the words counted now, off the markup exactly
  // as a save would serialize it; the phrases once the paint has spoken -
  // which the rescan below does at once when the vocabulary is already in,
  // and `onPainted` does later when it arrives.
  shownWords = wordsIn(rebuilt.innerHTML);
  foundPhrases = null;
  rootReadingSide(article);
  rescan();
  renderFacts();

  // The same door the orphan rows' links go through (D150, `webAddress`):
  // a stored address is data, and only the web's two schemes belong in an
  // `href` this page hands out (D171) - a `file:` page cannot be opened
  // from here anyway, and anything stranger has no business being a link.
  // Said in two places over the one rule (`sourceOf`): the menu's row, and
  // the site under the title (D232), where a reader who never opens the
  // menu meets it - the host the list row shows, as a link to the page in
  // a new tab. No web address, no row and no line.
  const from = sourceOf(piece.link);
  if (originalLink instanceof HTMLAnchorElement) {
    if (from === null) {
      originalLink.hidden = true;
    } else {
      originalLink.href = from.href;
      originalLink.target = "_blank";
      originalLink.rel = "noreferrer noopener";
      originalLink.hidden = false;
    }
  }
  if (sourceLine !== null && sourceLink instanceof HTMLAnchorElement && sourceSite !== null) {
    if (from === null) {
      sourceLine.hidden = true;
    } else {
      sourceSite.textContent = from.host;
      sourceLink.href = from.href;
      sourceLink.target = "_blank";
      sourceLink.rel = "noreferrer noopener";
      sourceLine.hidden = false;
    }
  }
  // With an article on screen the list is elsewhere, so the menu offers it -
  // and the highlights are always elsewhere from here. The search row shows
  // over any document (D119); the list views have filters of their own.
  if (navLibrary !== null) navLibrary.hidden = false;
  if (navMarks !== null) navMarks.hidden = false;
  if (navSearch !== null) navSearch.hidden = false;
  // The back arrow means the list again until a door says otherwise - the
  // quotes' door relabels it after this render (D108).
  setBackDoor(t("reader_back_to_list"), t("reading_list"));
  document.title = `${piece.title} - re/read`;

  shown =
    piece.origin === "book"
      ? {
          origin: "book",
          url: piece.url,
          segmentIndex: piece.segment?.index ?? 0,
          segmentCount: piece.segment?.count ?? 1,
        }
      : { origin: piece.origin, url: piece.url, credit: piece.credit };
  // A document of the list's own has an entry to come back by; a live page
  // has only the press that asked for it (D400).
  if (piece.origin !== "live") pressAnswered();
  // The voice follows the article, not the pair: this one may be in another
  // language, and the select in the panel is about whatever is on screen.
  applySpeech();
  updateListen();
  updateMarker();
  updateChromeTab();
  scrollTo(0, 0);
  windowStands();
  // The action rows are the caller's move, not taken here: the two callers
  // that restore a position must have them laid out BEFORE the scroll - the
  // bar stands above the article, and appearing later it would push the
  // restored block down the exact height it takes.
}

/**
 * The line under the byline (D226): how long the text on screen is, and how
 * many of the reader's saved phrases stand in it. Each piece only where it
 * says something: a text of pictures alone has no words to count, and the
 * phrases are said once something has been painted - never where there is
 * nothing to paint, so a reader who has saved nothing yet is not told
 * "none" over every text.
 */
function renderFacts() {
  if (factsElement === null) return;
  /** @type {string[]} */
  const pieces = [];
  if (wholeBookWords !== undefined) {
    // Under a book's title the length is the book's (D270), as its row in
    // the list says it: the stretch on screen is nothing the reader was told
    // about, and "2100 words - about 11 minutes" under the title of a novel
    // was a fact about this extension's storage. No count of saved phrases
    // here: the paint has only seen the stretch on screen, and "in this
    // text" under a book's title would claim the book.
    if (wholeBookWords !== null && wholeBookWords > 0) {
      pieces.push(plural(wholeBookWords, "reader_words"), timeLabel(wholeBookWords));
    }
    factsElement.textContent = pieces.join(" · ");
    factsElement.hidden = pieces.length === 0;
    return;
  }
  if (shownWords > 0) pieces.push(plural(shownWords, "reader_words"), timeLabel(shownWords));
  if (foundPhrases !== null) {
    pieces.push(
      foundPhrases === 0 ? t("reader_phrases_here_none") : plural(foundPhrases, "reader_phrases_here"),
    );
  }
  factsElement.textContent = pieces.join(" · ");
  factsElement.hidden = pieces.length === 0;
}

/**
 * About how long a count of words takes to read at the reader's own pace
 * (`readingPace`, D228), said the way the catalogue says it: minutes under
 * an hour, hours - and minutes, when there are any - above it
 * (`readingTime`). One place for the list's rows and the header.
 *
 * @param {number} words
 * @returns {string}
 */
function timeLabel(words) {
  const { hours, minutes } = readingTime(words, settings.readingPace);
  if (hours === 0) return t("reader_time_minutes", minutes.toLocaleString());
  if (minutes === 0) return t("reader_time_hours", hours.toLocaleString());
  return t("reader_time_hours_minutes", [hours.toLocaleString(), minutes.toLocaleString()]);
}

/**
 * The page parsed inert, with the address it came from as its base.
 *
 * @param {import("../lib/protocol.js").Page} page
 */
function parsePage(page) {
  const parsed = new DOMParser().parseFromString(page.html, "text/html");
  setBase(parsed, page.url);
  return parsed;
}

/**
 * Readability over the page - and over it once more when its first answer
 * holds a part of the body and not the rest, mended this time
 * (`lib/reader/split-body.js`). Two things are mended: a body cut into boxes
 * of one shape by advertising slots, of which Readability keeps the best box
 * alone (D286), and the paragraphs of a page that has them as `<div>`s - a
 * snapshot of archive.today - of which it drops the ones with many links
 * (D291).
 *
 * Readability rewrites the document it is given. That document is a
 * throwaway parse of somebody else's page, which is the only kind it should
 * ever get - never a live one - and the second run gets a parse of its own
 * for the same reason: nothing of the first is worth keeping but the strings
 * read off it. The second answer replaces the first only when it holds more
 * of the paragraphs in question; a page whose article came out whole is read
 * once, as before.
 *
 * @param {Document} parsed the page's first parse, which Readability rewrites
 * @param {() => Document} read the same page parsed afresh, on every call
 * @returns {ReadabilityArticle | null}
 */
function wholeArticle(parsed, read) {
  const boxes = bodyBoxes(parsed);
  const found = new Readability(parsed).parse();
  if (found === null || typeof found.textContent !== "string") return found;
  const lost = lostParts(boxes, found.textContent);
  if (lost === null) return found;

  const again = read();
  mendBody(bodyBoxes(again), lost);
  const second = new Readability(again).parse();
  if (second === null || typeof second.textContent !== "string") return found;
  return partsHeld(boxes, lost, second.textContent) > partsHeld(boxes, lost, found.textContent)
    ? second
    : found;
}

/**
 * One reading of a page: the whole article (`wholeArticle`), what the page
 * holds for figures (`lib/reader/lost-figures.js`), and how to parse the same
 * page afresh - what a later mending of that page starts from.
 *
 * @typedef {{
 *   found: ReadabilityArticle | null,
 *   figures: import("../lib/reader/lost-figures.js").PageFigures | null,
 *   read: () => Document,
 * }} Reading
 */

/**
 * @param {Document} parsed the page's first parse, which Readability rewrites
 * @param {() => Document} read the same page parsed afresh, on every call
 * @returns {Reading}
 */
function readingOf(parsed, read) {
  // Read before Readability is at the document: it rewrites what it is given.
  const figures = pageFigures(parsed);
  return { found: wholeArticle(parsed, read), figures, read };
}

/**
 * The whole article (`wholeArticle`), said once (D316). A page that changes
 * with the width of the window may hold its text twice - one copy for a
 * narrow window, one for a wide one - and display one of them; Readability
 * reads markup and no stylesheet, and gives back both. The content script
 * marks what the page was not displaying (`lib/reader/page-html.js`), and
 * when the article holds one of those hidden parts beside the shown text it
 * is a copy of, the page is read again without the part
 * (`lib/reader/hidden-twins.js`).
 *
 * The answer made without the parts replaces the first only when it holds
 * every text the first one held. A page without such a part - nearly every
 * page - is read exactly as before, and so is one whose article came out
 * saying everything once: what a page hides and says nowhere else stays.
 *
 * @param {import("../lib/protocol.js").Page} page
 * @param {Document} parsed the page's first parse, which Readability rewrites
 * @returns {Reading} the reading that stands: of the page as it came, or of
 *   the page without the parts
 */
function articleSaidOnce(page, parsed) {
  // Read before Readability is at the document: it rewrites what it is given.
  const twins = hiddenTwins(parsed);
  const first = readingOf(parsed, () => parsePage(page));
  const found = first.found;
  if (twins === null || found === null || typeof found.textContent !== "string") return first;
  const twice = saidTwice(twins, found.textContent);
  if (twice.length === 0) return first;

  const shown = () => {
    const doc = parsePage(page);
    dropParts(doc, twice);
    return doc;
  };
  const second = readingOf(shown(), shown);
  if (second.found === null || typeof second.found.textContent !== "string") return first;
  return keepsAll(twins, twice, found.textContent, second.found.textContent) ? second : first;
}

/**
 * An answer of Readability as two answers are compared for figures: its
 * text, and how many pictures its markup holds.
 *
 * @param {ReadabilityArticle} found
 * @param {string} text the answer's text, which the caller has checked is one
 * @returns {import("../lib/reader/lost-figures.js").Answer}
 */
function answerOf(found, text) {
  const content = typeof found.content === "string" ? found.content : "";
  const pictures = new DOMParser().parseFromString(content, "text/html").querySelectorAll("img").length;
  return { text, pictures };
}

/**
 * The article said once (`articleSaidOnce`), with the figures it lost between
 * texts it kept (D317). Readability takes a `<div>` out of an article by
 * counting what it holds, and the `<div>`s a layout wraps a figure in hold
 * nothing to count but the figure: two pictures and no paragraph where the
 * caption opens with an ornament, a third of the text in links where the
 * caption has one. The text of the article then comes out whole and its
 * photographs and their captions do not. When the article lacks a captioned
 * figure that the page has between two texts the article kept, the page is
 * read again with every wrapper of nothing but such figures out of the way
 * (`lib/reader/lost-figures.js`).
 *
 * This comes last, over the reading that stands, so that a page read without
 * its hidden copies is mended as that page - and so that the question of the
 * copies is settled between two answers neither of which has the figures. The
 * second answer replaces the first only when it is the first with figures
 * brought back and nothing else; a page whose figures all came through, or
 * that has none with a caption, is read as before.
 *
 * @param {import("../lib/protocol.js").Page} page
 * @param {Document} parsed the page's first parse, which Readability rewrites
 * @returns {ReadabilityArticle | null}
 */
function articleWithFigures(page, parsed) {
  const { found, figures, read } = articleSaidOnce(page, parsed);
  if (figures === null || found === null || typeof found.textContent !== "string") return found;
  const lost = lostFigures(figures, found.textContent);
  if (lost.length === 0) return found;

  const freed = () => {
    const doc = read();
    freeFigures(doc, lost);
    return doc;
  };
  const mended = read();
  // A figure that stands beside the text already went for another reason,
  // and the same page read again would give the same answer.
  if (freeFigures(mended, lost) === 0) return found;
  const second = wholeArticle(mended, freed);
  if (second === null || typeof second.textContent !== "string") return found;
  return bringsBack(figures, lost, answerOf(found, found.textContent), answerOf(second, second.textContent))
    ? second
    : found;
}

/**
 * The article on the page (`articleWithFigures`), with its title checked
 * against the page (D309): metadata left over from the page a site's own
 * navigation came from gives way to the page's one heading, where the tab's
 * title vouches for it (`lib/reader/page-title.js`). The heading is read off
 * the first parse before Readability rewrites it.
 *
 * @param {import("../lib/protocol.js").Page} page
 * @returns {ReadabilityArticle | null}
 */
function extractArticle(page) {
  const parsed = parsePage(page);
  const headings = pageHeadings(parsed);
  const found = articleWithFigures(page, parsed);
  if (found !== null && typeof found.title === "string" && found.title !== "") {
    found.title = freshTitle({ found: found.title, tabTitle: page.title, headings });
    // The site's own name at the title's end goes where the title is first
    // read (`withoutSiteName`): the row under it names the site already.
    found.title = withoutSiteName({
      title: found.title,
      siteName: typeof found.siteName === "string" ? found.siteName : null,
      hostname: sourceOf(page.url)?.host ?? null,
    });
  }
  return found;
}

/**
 * @param {import("../lib/protocol.js").Page} page
 * @param {SavedMeta | null} kept the list's row for the page's address, or
 *   null when the list holds none
 */
function renderLive(page, kept) {
  const found = extractArticle(page);
  if (found === null || typeof found.content !== "string") {
    showNotice(t("reader_no_article"));
    if (shown === null) void showLibrary();
    else pressAnswered();
    return;
  }

  renderArticle({
    origin: "live",
    url: page.url,
    title: liveTitle(typeof found.title === "string" && found.title !== "" ? found.title : page.title, kept),
    credit: asCredit(found),
    dir: typeof found.dir === "string" && found.dir !== "" ? found.dir : null,
    lang: typeof found.lang === "string" && found.lang !== "" ? found.lang : null,
    link: page.url,
    source: new DOMParser().parseFromString(found.content, "text/html").body,
  });
  // A live page starts at the top, so the action rows may come when they come
  // - and with the default keep (D124) they wait for the database to have its
  // say about this address, rather than saying Save for a moment first.
  const rendered = shown;
  if (rendered !== null) void openLiveActions(rendered);
  // The marks a past reading left under this address (D106) arrive on their
  // own: paint takes no room, so nothing waits on it.
  void getMarks(page.url)
    .then((marks) => {
      if (shown !== rendered) return;
      docMarks = marks;
      repaintMarks();
    })
    .catch(() => undefined);
}

/**
 * @param {import("../lib/store/saved-article.js").SavedArticle} saved
 * @param {import("../lib/reader/article.js").Pictures} [pictures] the saved
 *   pictures, by the addresses the text asks for
 */
function renderSaved(saved, pictures) {
  renderArticle({
    origin: "saved",
    url: saved.url,
    title: saved.title,
    credit: asCredit(saved),
    dir: saved.dir,
    lang: saved.lang,
    link: saved.url,
    // Our own serialized markup - and still not trusted back: parsed inert and
    // rebuilt through the allowed list again, like anything else rendered here.
    source: new DOMParser().parseFromString(saved.content, "text/html").body,
    pictures,
    answer: saved.pair ?? null,
  });
}

/**
 * The saved pictures as the rebuild shows them (D145): each one behind a
 * `blob:` address of this page's making, found by the address the text
 * asks for. The addresses are the caller's to remember - they are revoked
 * when the article leaves the screen, and a render made before they stand
 * would revoke them first.
 *
 * @param {import("../lib/reader/pictures.js").PictureRow[]} rows
 * @returns {{ resolve: import("../lib/reader/article.js").Pictures, addresses: string[] }}
 */
function shownPictureSet(rows) {
  /** @type {Map<string, { url: string, width: number, height: number }>} */
  const bySource = new Map();
  /** @type {string[]} */
  const addresses = [];
  for (const row of rows) {
    if (bySource.has(row.src)) continue;
    const address = URL.createObjectURL(new Blob([row.data], { type: row.mime }));
    addresses.push(address);
    bySource.set(row.src, { url: address, width: row.width, height: row.height });
  }
  return { resolve: (src) => bySource.get(src) ?? null, addresses };
}

/**
 * The reading position of a saved document: which top-level block was at the
 * top of the screen, written back to the database so that opening the
 * document again starts where its reader stopped. Structural rather than a
 * scroll offset, so a change of font size or measure changes nothing; only
 * for documents the database holds, because the position row leaves in the
 * same transaction as its document. No UI anywhere - the behaviour is meant
 * to be invisible, and losing a position only ever costs starting at the top.
 */

/** The debounced save a scroll has started, if one is pending. */
let positionTimer = /** @type {ReturnType<typeof setTimeout> | null} */ (null);

/**
 * What tells the reader's own moves from everything else that moves the
 * window or winds the row's clock (D368, `withMove`): the row of the
 * document on screen as it was last read or written; whether the reader has
 * moved since; and where the window stood when it was last put somewhere,
 * or the text laid out anew, without them. A scroll that finds it still
 * there is the echo of that, and no move.
 *
 * @type {import("../lib/reader/position.js").ReadingPosition | null}
 */
let keptPlace = null;
let readerMoved = false;
let standsAt = 0;

/** The window put somewhere, or left somewhere, by something that is not the reader. */
function windowStands() {
  standsAt = window.scrollY;
}

/**
 * A document has been rendered, and `position` is its row: what the next
 * save is laid against. Rendered over itself - its pictures just fetched,
 * another part of the same book - the text that left wrote its row after
 * this one was read, and that one stands.
 *
 * @param {string} docId
 * @param {import("../lib/reader/position.js").ReadingPosition | null} position
 */
function placeOpened(docId, position) {
  const later = keptPlace?.docId === docId && keptPlace.updatedAt > (position?.updatedAt ?? 0);
  if (!later) keptPlace = position;
  readerMoved = false;
}

/** The article's rebuilt root: its children are the top-level blocks. */
function contentRoot() {
  return contentElement?.firstElementChild ?? null;
}

/**
 * How far down the window the stuck chrome reaches. Below this line is the
 * visible text; the voice keeps its spoken sentence under it, and the
 * position means the first block still under it. Measured at each ask,
 * because an open panel makes the chrome taller for as long as it is open.
 */
function chromeFold() {
  let fold = barFold();
  // The panels hang under the bar as sheets since D233's smoke (reader.css)
  // rather than growing the box: open, a sheet is chrome over the text all
  // the same - the voice must not park a line under it, nor the bubble
  // stand beneath it - so the fold reaches to its foot while it stands.
  for (const panel of [displayPanel, menuPanel]) {
    if (panel === null || panel.hidden) continue;
    fold = Math.max(fold, panel.getBoundingClientRect().bottom);
  }
  return fold;
}

/**
 * How far down the window the bar itself reaches - the stuck box without
 * the sheets that may hang under it. What the pages are cut under (D233):
 * a sheet opening over the text must not re-cut them, and closing it must
 * not move the reading.
 */
function barFold() {
  return Math.max(0, chromeBox?.getBoundingClientRect().bottom ?? 0);
}

/**
 * Where the visible text begins: under the chrome - and, read by pages
 * (D233), under the page's head as well, its curtain and its margin. The
 * strip between the bar's edge and the page's first line is paper over the
 * tail of the page before, and whatever measures "the first visible line"
 * from the bar's edge finds that tail instead: the voice began a page on
 * the paragraph before it, and the position saved under the curtain reopened
 * a page early (Michał's smoke, 2026-09-17). The voice, the position and the
 * bubble's room all measure from here.
 *
 * @returns {number}
 */
function textFold() {
  return paged() ? pageBand().top : chromeFold();
}

/**
 * The block being read: the one at the top of the visible text, just under
 * the chrome. One `elementFromPoint` and a climb - nothing observes anything
 * between saves. The point can land on something that is not a block (the
 * margin between two paragraphs, the bubble standing over the text); then
 * the blocks' own rects answer instead.
 *
 * @param {number} [line] the line the place is measured at, window
 *   coordinates (`placeLine`)
 * @returns {number | null}
 */
function topBlockIndex(line = textFold() + FOLD_REACH) {
  const root = contentRoot();
  if (root === null || root.children.length === 0) return null;

  const hit = document.elementFromPoint(window.innerWidth / 2, line);
  for (let node = hit; node !== null && node !== root; node = node.parentElement) {
    if (node.parentElement === root) return Array.prototype.indexOf.call(root.children, node);
  }
  return blockAtLine(
    Array.from(root.children, (block) => block.getBoundingClientRect()),
    line,
  );
}

/**
 * The line the reading position is measured at, window coordinates: just
 * under the top of the visible text. Read by pages that is the top of the
 * page being read, wherever the window happens to stand: the bubble scrolls
 * the window to make room for itself (D97, D138), and a position taken off
 * the window then would name a line from the middle of the page - which the
 * next opening would cut the pages from (D303).
 *
 * @param {PageTable | null} pages the table as it stands (`pagesNow`)
 * @returns {number}
 */
function placeLine(pages) {
  const top = pages === null ? undefined : pages.tops[pageShown(pages)];
  return top === undefined ? textFold() + FOLD_REACH : top - window.scrollY + FOLD_REACH;
}

/**
 * The first character of the line the visible text begins with, as an
 * offset into its block's prose - the language a highlight's ends are
 * written in (`anchorOf`), so the two read one walk. The line is the first
 * of the block's whose box ends under the measuring line: the page's first
 * line read by pages, the line the bar's edge runs through read by
 * scrolling. Found by its characters' own boxes - the first text node with
 * a box under the line, and in it, by halves, the first character that has
 * one (`lineStartIn`'s way: a node's characters never climb back up).
 *
 * Null wherever the place is not a line of this block's text, and the
 * position is then its block alone, as it was before D303:
 *   - the block begins under the line - the head of an article above its
 *     first paragraph, the gap between two blocks. Naming the block's first
 *     line there would cut the pages from it at the next opening, and leave
 *     the head on a page of its own;
 *   - a picture stands between the line and the first character under it
 *     (a figure over its caption): the picture is what the text begins with.
 *
 * @param {Element} root the content root, whose children are the blocks
 * @param {number} at the block's index
 * @param {number} line window coordinates
 * @returns {number | null}
 */
function topLineOffset(root, at, line) {
  const block = root.children[at];
  if (block === undefined || block.getBoundingClientRect().top > line) return null;
  const range = document.createRange();
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text) || node.length === 0) continue;
    range.selectNodeContents(node);
    let reaches = false;
    for (const rect of range.getClientRects()) {
      if (rect.height > 0 && rect.bottom > line) {
        reaches = true;
        break;
      }
    }
    if (!reaches) continue;
    let low = 0;
    let high = node.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      range.setStart(node, mid);
      range.setEnd(node, mid + 1);
      const rect = range.getClientRects()[0];
      // A character with no box - a collapsed space at a line's end - is
      // the line before's.
      if (rect !== undefined && rect.bottom > line) high = mid;
      else low = mid + 1;
    }
    range.setStart(node, low);
    range.setEnd(node, low + 1);
    const first = range.getClientRects()[0];
    if (first === undefined) return null;
    for (const picture of block.querySelectorAll("img, svg, video, canvas")) {
      const rect = picture.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom > line && rect.bottom <= first.top + 1) return null;
    }
    // The segment is not part of the answer; the block and the offset are.
    const span = anchorOf(range, root, 0);
    return span === null || span.start.block !== at ? null : span.start.offset;
  }
  return null;
}

/**
 * Where the reading stands, as the row a save writes - or null where there
 * is no row to write. Measured, never remembered: the one answer the save
 * below writes, a look through the pictures compares its last close with,
 * and the way back from a picture's place returns to (D319).
 *
 * @returns {import("../lib/reader/position.js").ReadingPosition | null}
 */
function positionNow() {
  const target = shown;
  // Only documents the database holds: a live page has no row for the
  // position to belong to. A book's place is its segment and the block in it.
  if (target === null || target.origin === "live") return null;
  const root = contentRoot();
  const pages = pagesNow();
  const line = placeLine(pages);
  const at = topBlockIndex(line);
  if (root === null || at === null) return null;
  const segment = target.origin === "book" ? target.segmentIndex : 0;
  // Read by pages, "read" is the page on screen out of the part's pages
  // (D233): the window's edge would count the screen of padding the
  // layout keeps under the last line.
  const percent =
    pages === null
      ? measuredPercent(window.scrollY, window.innerHeight, document.documentElement.scrollHeight)
      : pagePercent(pageShown(pages), pages.tops.length);
  return positionRecord(target.url, segment, at, Date.now(), percent, topLineOffset(root, at, line));
}

/**
 * Writes where the reading stands, now. Quiet on every failure: a position
 * is a convenience, and nothing about keeping one may interrupt the reading
 * it is about.
 */
function savePositionNow() {
  if (positionTimer !== null) {
    clearTimeout(positionTimer);
    positionTimer = null;
  }
  const measured = positionNow();
  if (measured === null) return;
  keptPlace = withMove(measured, keptPlace, readerMoved);
  readerMoved = false;
  windowStands();
  void putPosition(keptPlace).catch(() => undefined);
}

/**
 * The save a scroll had put off, taken before the article leaves the screen:
 * turning back to the list must not lose the last second and a half of
 * scrolling to the debounce.
 */
function flushPosition() {
  if (positionTimer !== null) savePositionNow();
}

// Scrolling is the one signal that the place moved - including the scrolls
// reading aloud makes on its own, which is what keeps the position current
// while the page reads itself. One cheap read per save, at most every
// second and a half; nothing runs between scrolls.
//
// Listened for on the document in the capture phase, not on `window`: with
// the root's sideways overflow clipped (the sticky strip's underlay, D93),
// Firefox hands the viewport's scroll events to an element, and an element's
// scroll never bubbles - a window listener simply never fires there, and no
// scroll ever got saved. The capture path is the one road every engine's
// scroll must take, whichever node it decides to aim at. Scrolls inside an
// article's own boxes (code, tables) arm the debounce too; the save then
// re-measures the window and writes the same place - a spare write, never a
// wrong one.
document.addEventListener(
  "scroll",
  () => {
    if (shown === null || shown.origin === "live") return;
    // Under a pixel is an engine's rounding of where it was put.
    if (Math.abs(window.scrollY - standsAt) >= 1) readerMoved = true;
    if (positionTimer !== null) clearTimeout(positionTimer);
    positionTimer = setTimeout(savePositionNow, POSITION_SAVE_DELAY);
  },
  { capture: true, passive: true },
);

// The tab going away or to the background writes at once: the debounce is
// for scrolling, not for closing, and `pagehide` is the last word this page
// gets anywhere.
window.addEventListener("pagehide", () => savePositionNow());

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") savePositionNow();
  // The list come back to from another tab or another app is opened anew to
  // its reader (D407).
  else if (document.body.dataset["view"] === "list") cloudCopy.receiveByItself();
});

/**
 * The line a position remembers (D303), found again in the document on
 * screen: where its first character stands now, and the place in the text
 * the pages can be cut from (`pageAnchor`'s shape). `from` is how far up a
 * page may open and still open on this line - the line's own top, or for a
 * block's first line the block's top, since a page that opens with a block
 * opens on its edge or on its first line as the cut fell.
 *
 * Null for a row without the offset, and for one whose offset is not a
 * character of this block any more - a sanitizer tightened since, the
 * mark's own bargain (`rangeOfMark`) - and the position is then its block.
 *
 * @param {Element} root
 * @param {number} at the block's index
 * @param {number | undefined} offset
 * @returns {{ anchor: { block: Element, node: Text, offset: number }, top: number, from: number } | null}
 */
function keptLine(root, at, offset) {
  const block = root.children[at];
  if (block === undefined || offset === undefined) return null;
  const range = rangeWithin(root, at, offset, offset + 1);
  if (range === null || !(range.startContainer instanceof Text)) return null;
  const rect = range.getClientRects()[0];
  if (rect === undefined) return null;
  const anchor = { block, node: range.startContainer, offset: range.startOffset };
  const scrolled = window.scrollY;
  const own = rect.top + scrolled;
  // The line's top as the cutter measures lines - unless the lines of this
  // block cannot be told apart (boxes that overlap from line to line are
  // one box to it), and the "line" found is most of the block: then the
  // character's own top is the place.
  const snapped = anchorY(anchor);
  const top = snapped === undefined || own - snapped > rect.height ? own : snapped;
  const first = lineBoxes(block)[0];
  const opens = first !== undefined && top <= first.top + 1;
  return { anchor, top, from: opens ? Math.min(top, block.getBoundingClientRect().top + scrolled) : top };
}

/**
 * Puts a just-rendered document back where its reader stopped. Nothing to
 * restore - no row, another segment, an index past the end of a document
 * since overwritten - means the top, where `renderArticle` already left it.
 *
 * @param {import("../lib/reader/position.js").ReadingPosition | null} position
 * @param {number} [segmentIndex] the segment on screen - a book's, or an
 *   article's implicit zero
 */
function restorePosition(position, segmentIndex = 0) {
  const root = contentRoot();
  if (root === null) return;
  const at = restoredIndex(position, segmentIndex, root.children.length);
  if (at === null) {
    // The top - and, read by pages, the first page squared under the bar
    // with its curtain drawn (D233).
    settlePage();
    return;
  }
  const block = root.children[at];
  if (block === undefined) return;
  // The table first, the boxes second: the first cut of a document holds
  // its pictures to the band, and everything below is measured in that
  // layout.
  const pages = pagesNow();
  const line = keptLine(root, at, position?.offset);
  if (pages !== null && line !== null) {
    // Read by pages, the page opens on the remembered line (D303). The
    // pages as they were just cut from the head do, wherever nothing has
    // changed since the save; cut for another window or another type size,
    // or saved over a table that was cut from the page being read (D238),
    // they do not - and are cut again from the line, the cut D238 makes
    // when a bar stands up: the page keeps its first line, and the pages
    // before it end on it.
    let table = pages;
    let page = pageOpeningOn(table.tops, line.from, line.top);
    if (page === null) {
      pageAnchor = line.anchor;
      pagesStale = true;
      table = pagesNow() ?? pages;
      page = pageAt(table.tops, line.top);
    }
    showPageOf(table, page);
    return;
  }
  if (pages !== null) {
    // No line to open on: the place is the page that opens in the block -
    // not the page its first line stands on, which for a paragraph running
    // over a page's edge is the page before the one that was read
    // (`reopenedPage`, D302).
    const scrolled = window.scrollY;
    const box = block.getBoundingClientRect();
    const above = block.previousElementSibling?.getBoundingClientRect().bottom;
    showPageOf(
      pages,
      reopenedPage(
        pages.tops,
        { top: box.top + scrolled, bottom: box.bottom + scrolled },
        above === undefined ? -Infinity : above + scrolled,
        position?.percent,
      ),
    );
    return;
  }
  if (line !== null) {
    // Scrolled, the remembered line stands under the bar (D303) - a block's
    // first line with the block's own edge there, as every block did.
    scrollTo(0, Math.max(0, line.from - chromeFold()));
    return;
  }
  block.scrollIntoView({ behavior: "instant", block: "start" });
  // `scrollIntoView` puts the block at the window's very top, which the
  // sticky chrome covers; step back so its first line lands under the bar.
  scrollBy(0, -chromeFold());
  // A block taller than the window - one endless paragraph - is the shape
  // the anchor cannot answer for: its top may be screens away from where
  // the reading stopped. The stored percent finds the place inside it.
  const rect = block.getBoundingClientRect();
  const blockTop = rect.top + window.scrollY;
  const fine = fineScrollTop(
    blockTop,
    rect.height,
    window.innerHeight,
    position?.percent,
    document.documentElement.scrollHeight,
  );
  if (fine !== null) scrollTo(0, fine);
}

/**
 * The strip of the window the article is actually read in (D127): under the
 * stuck chrome, above whichever bar stands at the foot of the window. In
 * viewport coordinates, measured at each ask - an open panel makes the chrome
 * taller, and either bar comes and goes.
 *
 * The visual viewport rather than the window's own height, for the reason the
 * bubble's `visibleBox` gives (D97): on Android the browser's address bar
 * slides in and out of the window's height, and paging by a height that
 * counts a bar standing over the text would hide the very lines this measures
 * to keep.
 *
 * @param {number} [fold] the chrome's reach to measure under - the whole
 *   chrome with any open sheet by default; the bar alone for the pages
 * @returns {{ top: number, bottom: number }}
 */
function readableBand(fold = chromeFold()) {
  const view = window.visualViewport;
  const seen =
    view === null
      ? { top: 0, bottom: document.documentElement.clientHeight }
      : { top: view.offsetTop, bottom: view.offsetTop + view.height };

  let bottom = seen.bottom;
  // The page's foot (D233, D238) stands at the window's foot like the bars,
  // and is measured like them - and like them measures as nothing while it
  // is not laid out. Whatever stands lowest ends the band: the pages are
  // cut above a bar as the scroll layout's turns are (D238 - the page keeps
  // its first line when a bar stands up, and gives its last lines to the
  // curtain), so nothing is ever laid under one.
  for (const bar of [speechBar, markBar, pageFooter]) {
    if (bar === null || bar.hidden) continue;
    const edge = bar.getBoundingClientRect().top;
    // A bar measured at nothing is a bar that is not laid out; taking that
    // for the floor of the text would page by one line forever.
    if (edge > 0) bottom = Math.min(bottom, edge);
  }
  return { top: Math.max(fold, seen.top), bottom };
}

/**
 * One line of the text being read, which is what a page turn keeps on screen.
 * Read off the body, where the article's type lives (`reader.css`), so the
 * overlap grows with the reader's own size setting rather than with a number
 * written here.
 *
 * @returns {number}
 */
function readingLine() {
  const line = Number.parseFloat(getComputedStyle(document.body).lineHeight);
  return Number.isFinite(line) && line > 0 ? line : 24;
}

/**
 * The line box straddling the fold, measured where the article's own text
 * stands: one caret hit just under the stuck chrome, in the middle of the
 * text column, and the rect of the character the hit lands on. Null when
 * there is nothing to measure - the fold in a picture or in the gap between
 * paragraphs, a bubble standing over the point, an engine without
 * `caretPositionFromPoint` - and every null leaves the turn where the step
 * put it, which is where every turn landed before this measured anything.
 *
 * @param {number} fold
 * @returns {{ top: number, bottom: number } | null}
 */
function foldLineBox(fold) {
  if (typeof document.caretPositionFromPoint !== "function") return null;
  if (contentElement === null) return null;
  const column = contentElement.getBoundingClientRect();
  const position = document.caretPositionFromPoint(column.left + column.width / 2, fold + 2);
  if (position === null) return null;
  const node = position.offsetNode;
  if (!(node instanceof Text) || node.length === 0 || !contentElement.contains(node)) return null;
  const at = Math.min(position.offset, node.length - 1);
  const range = document.createRange();
  range.setStart(node, at);
  range.setEnd(node, at + 1);
  const rect = range.getBoundingClientRect();
  return rect.height > 0 ? { top: rect.top, bottom: rect.bottom } : null;
}

/**
 * Whether this is an Apple platform, where Option with an arrow is the
 * system's own paging pair (D170): Blink maps Alt-Up/Down to PageUp/Down on
 * the Mac alone, Gecko does the same through Cocoa's key bindings, and an
 * iPad with a hardware keyboard pages like the Mac it reports itself as
 * (`MacIntel`) - the `iP` prefix catches the ones that still say `iPad`.
 */
const macPaging = navigator.platform.startsWith("Mac") || navigator.platform.startsWith("iP");

/**
 * Turning the page with the keyboard (D127) - the hardware page keys of an
 * e-reader among them, which is where this came from: the browser pages by a
 * screenful it measures against the whole window, and the reader's chrome is
 * stuck over the top of that window, so a few lines of every page landed
 * behind the bar and had to be scrolled back to (reported from a Boox Page).
 *
 * Only while an article is on screen, which is the stylesheet's own condition
 * for sticking the chrome: over the reading list and the highlights page
 * nothing stands over the text and the browser's own paging is already right.
 * Which press is ours is decided in `lib/reader/paging.js`, where it can be
 * tested; so is how far one goes, and the nudge that squares the landing
 * with the text so every page opens on a whole first line.
 *
 * @param {KeyboardEvent} event
 */
function onPageKey(event) {
  if (article === null || article.hidden) return;
  // A room over the reading (D243) owns the window; the keys inside its
  // frame are its own, and a key that reaches this document must not turn
  // a page nobody can see.
  if (roomShown !== null) return;

  const target = event.target instanceof HTMLElement ? event.target : null;
  const press = {
    key: event.key,
    shift: event.shiftKey,
    alt: event.altKey,
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    mac: macPaging,
    tag: target?.tagName ?? "",
    editable: target?.isContentEditable ?? false,
    reading: readingState() !== "off",
    dialog: document.querySelector("dialog[open]") !== null,
    paged: paged(),
    // Aimed at the bubble - the focus inside it - the key is the bubble's
    // (D285): left to the browser, it scrolls the bubble's list. The shadow
    // root is closed, so the target of such a press is the bubble's host.
    bubble: bubbleOwns(event.target),
  };
  // Scrolled, a book's text ends where the stretch on screen ends: a key
  // that moves the text on, pressed with the window already standing at
  // that end, opens what follows - and at the text's beginning, what came
  // before (D275). The press that arrives at the end only arrives: the
  // window is asked where it stands before this press has moved it.
  const past = paged() ? null : edgeKeyTurn({ ...press, repeat: event.repeat });
  if (past !== null && atEdgeFor(edgeNow(), past) && mayCarryOn(past)) {
    event.preventDefault();
    carryOn(past);
    return;
  }
  const turn = pageTurn(press);
  if (turn === null) return;

  event.preventDefault();
  // Read by pages (D233), a turn is a page of the table, not a screenful:
  // the arithmetic below is the scroll layout's.
  if (paged()) {
    // The turn takes the phrase out of the window, and a bubble without its
    // phrase closes with the page it stood on (D285) - the wheel and the
    // swipe do the same. Never mid-stretch (D239): a key pressed with the
    // other hand while a range is being dragged turns the page under the
    // range, which then grows onto it. Scrolled, the bubble rides with its
    // phrase (D82).
    if (bubbleOpen() && !stretching) dismiss();
    turnPage(turn);
    return;
  }
  if (turn === "first" || turn === "last") return;
  const band = readableBand();
  const step = pageStep(band, readingLine());
  // Instantly, and nothing here says otherwise: a smooth scroll on an e-ink
  // panel is a page of smeared refreshes. The scroll itself arms the position
  // save like any other, so where the reading stands follows the keys.
  scrollBy(0, turn === "down" ? step : -step);
  // The step lands where it lands; the line it leaves cut at the fold is
  // measured and given back (or tucked away) before the browser paints, so
  // even an e-ink panel shows one turn, opening on a whole first line.
  const nudge = foldSnap(turn, band.top, foldLineBox(band.top), step / 2);
  if (nudge !== 0) scrollBy(0, nudge);
}

document.addEventListener("keydown", onPageKey);

/**
 * Scrolling past the end of a book's text (D275, the rule is in
 * `lib/reader/pages.js`): the gesture the reader is already making carries
 * the reading over a border nobody told them about (D270). Three inputs,
 * one rule - the gesture has to begin with the window standing at the edge
 * - and one act, the very one the two quiet steps around the text press.
 */

/** When a gesture at the edge last opened another stretch - the cooldown's clock. */
let edgeTurnedAt = -Infinity;

/** The wheel's gesture in flight, as the edge rule keeps it. */
let edgeWheelState = edgeWheelStart();

/**
 * The finger on the glass, from its landing: where it landed, where the
 * window stood then, whether it stayed alone. Null when the landing is not
 * a gesture the edge rule has anything to say about.
 *
 * @type {{ id: number, x: number, y: number, startedAt: import("../lib/reader/pages.js").WindowEdge, alone: boolean } | null}
 */
let edgeTouch = null;

/** Where the window stands against the two ends of the text, right now. */
function edgeNow() {
  return windowEdge(window.scrollY, window.innerHeight, document.documentElement.scrollHeight);
}

/** What stands over the text, or beside it, and answers a gesture itself. */
const EDGE_DEAF = ".reader-chrome, dialog, .speech-bar, .mark-bar, .note-popover";

/**
 * Whether a gesture at the text's edge may open another stretch of it: over
 * a book read by scrolling, with text in that direction, and with nothing
 * else in the hand - no room over the reading (D243), no open sheet or
 * dialog, no pen (its strokes are drags), no range being stretched and no
 * selection standing, no bubble open - and not within a moment of the last
 * carry.
 *
 * @param {"down" | "up"} turn
 * @returns {boolean}
 */
function mayCarryOn(turn) {
  const target = shown;
  if (target === null || target.origin !== "book" || paged()) return false;
  if (article === null || article.hidden) return false;
  const frame = bookFrame({ index: target.segmentIndex, count: target.segmentCount });
  if (turn === "down" ? !frame.onward : !frame.earlier) return false;
  if (roomShown !== null || anyPanelOpen() || document.querySelector("dialog[open]") !== null) return false;
  if (markerOn || stretching || bubbleOpen()) return false;
  if (window.getSelection()?.isCollapsed === false) return false;
  return performance.now() - edgeTurnedAt >= EDGE_COOLDOWN_MS;
}

/**
 * The carry itself - what "Continue reading" and "Earlier text" press: on,
 * with the text being left counted as finished (D209); back, to the end of
 * what came before.
 *
 * @param {"down" | "up"} turn
 */
function carryOn(turn) {
  // The wheel's gesture is left as the rule left it - spent, its clock
  // running: what is still to come of the same push, a trackpad's momentum
  // most of all, must not read as a new gesture over the text just opened.
  edgeTurnedAt = performance.now();
  if (turn === "down") countFinished();
  turnSegment(turn === "down" ? 1 : -1);
}

// The wheel and the trackpad. Passive, and asking the document for its
// height only at a gesture's first event and while one pushes against the
// edge (`edgeWheel`) - every other scroll passes through untouched.
document.addEventListener(
  "wheel",
  (event) => {
    if (paged() || shown === null || shown.origin !== "book" || roomShown !== null) return;
    const over = event.target instanceof Element ? event.target : null;
    if (over !== null && over.closest(EDGE_DEAF) !== null) return;
    // A zoom chord and a sideways scroll are not a push against the end.
    const sideways = event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
    const { state, turn } = edgeWheel(
      edgeWheelState,
      {
        delta: sideways ? 0 : wheelPixels(event.deltaY, event.deltaMode, window.innerHeight),
        now: performance.now(),
        lastTurnAt: edgeTurnedAt,
      },
      edgeNow,
    );
    edgeWheelState = state;
    if (turn !== null && mayCarryOn(turn)) carryOn(turn);
  },
  { passive: true },
);

// The finger. Touch events rather than pointer events: a pan belongs to
// the browser, which takes the pointer away the moment it begins
// (`pointercancel`), while the touch goes on being reported to its lift.
// Read at the lift, so nothing happens under a finger still on the glass
// and a drag taken back asks for nothing.
document.addEventListener(
  "touchstart",
  (event) => {
    if (event.touches.length !== 1) {
      if (edgeTouch !== null) edgeTouch.alone = false;
      return;
    }
    edgeTouch = null;
    if (paged() || shown === null || shown.origin !== "book" || roomShown !== null) return;
    const over = event.target instanceof Element ? event.target : null;
    if (over !== null && over.closest(EDGE_DEAF) !== null) return;
    const touch = event.touches[0];
    const startedAt = edgeNow();
    if (touch === undefined || startedAt === null) return;
    edgeTouch = { id: touch.identifier, x: touch.clientX, y: touch.clientY, startedAt, alone: true };
  },
  { capture: true, passive: true },
);

document.addEventListener(
  "touchend",
  (event) => {
    const began = edgeTouch;
    if (began === null) return;
    const touch = Array.from(event.changedTouches).find((one) => one.identifier === began.id);
    // Another finger lifting: the gesture is still on the glass.
    if (touch === undefined) return;
    edgeTouch = null;
    const turn = edgeSwipe({
      startedAt: began.startedAt,
      edge: edgeNow(),
      dx: touch.clientX - began.x,
      dy: touch.clientY - began.y,
      alone: began.alone,
      now: performance.now(),
      lastTurnAt: edgeTurnedAt,
    });
    if (turn !== null && mayCarryOn(turn)) carryOn(turn);
  },
  { capture: true, passive: true },
);

document.addEventListener(
  "touchcancel",
  () => {
    edgeTouch = null;
  },
  { capture: true, passive: true },
);

/**
 * Reading by pages (D233): the document stays the window's scroller, and
 * moves only by whole pages.
 *
 * A page is a stretch of the column that fits the readable band, cut so
 * that it opens and closes on a whole line: the table of page tops is cut
 * from the flow's blocks and, where a page's edge falls inside a block,
 * from that block's own line boxes (`lib/reader/pages.js`, where the rule is
 * tested). A turn is one `scrollTo` to a page's top under the stuck chrome
 * plus the curtain drawn over whatever the window still shows below the
 * page's last line - both in one task, so an e-ink panel sees one refresh,
 * the same bargain D127 and D143 made. The finger and the wheel do not
 * scroll the window (the stylesheet), a tap on the page's outer thirds
 * turns it, and every scroll the reader makes for its own reasons - a
 * position restored, a search hit, a heading, the spoken line - lands on
 * the page its target stands on.
 *
 * The table is measured on the ask and kept while nothing that cuts pages
 * has changed: the band's height (a panel opening, a bar standing up, the
 * window resized), the document's height (a picture arriving, the type
 * resized) and the document itself (`epoch`). What it measures is blocks
 * first and lines only where a cut falls, so a book's part costs one or
 * two line walks a page.
 */

/** Whether the document on screen is being read by pages right now. */
function paged() {
  return effectiveLayout(settings.reader) === "paged" && article !== null && !article.hidden;
}

/**
 * @typedef {object} PageTable
 * @property {number[]} tops where every page begins, document coordinates
 * @property {number} height the band the pages were cut for
 * @property {number} extent the document's scroll height they were cut from
 * @property {number} epoch the document they were cut from
 * @property {Element[]} blocks the flow's blocks the pages were cut from
 * @property {import("../lib/reader/pages.js").Box[]} boxes their boxes,
 *   document coordinates, as they stood at the cut
 * @property {number | null} anchor the top of the page turned to last (D238):
 *   the page the window is on while nothing has moved it, and the one it
 *   goes back to when something has - the bubble's ride, the text
 *   re-wrapped under a re-cut. Null for a table nobody has turned in yet.
 * @property {boolean} shortHead whether the table was cut from a page
 *   further on than the first (D238): the first page is then what was left
 *   above the pages cut back from it, and may be a line or two over an
 *   empty page (`showPageOf` cuts it again when it is shown)
 */

/** @type {PageTable | null} */
let pageTable = null;

/** The page under the chrome (`main#page`): the flow's own box. */
const pageMain = document.getElementById("page");

/**
 * One of the stylesheet's lengths (`--page-air`, `--page-foot-air` in
 * reader.css) in CSS pixels, read rather than repeated: two copies of one
 * margin would part on the first edit. In the interface's own unit there,
 * so a margin grows with a device's text zoom the way the bar does.
 *
 * @param {string} name the custom property
 * @param {number} fallback in rem, for a stylesheet that does not say
 * @returns {number}
 */
function airToken(name, fallback) {
  const root = getComputedStyle(document.documentElement);
  const rem = Number.parseFloat(root.fontSize);
  const unit = Number.isFinite(rem) && rem > 0 ? rem : 16;
  const declared = /^\s*([\d.]+)\s*(rem|px)\s*$/.exec(root.getPropertyValue(name));
  if (declared === null) return unit * fallback;
  const amount = Number.parseFloat(declared[1] ?? "");
  if (!Number.isFinite(amount)) return unit * fallback;
  return declared[2] === "px" ? amount : amount * unit;
}

/**
 * A page's top margin: the room a page of paper keeps between the bar's
 * edge and its first line (Michał's smoke, 2026-09-17: the first line
 * stood against the bar's border, and against the window's edge with the
 * bar folded).
 *
 * @returns {number}
 */
function pageAir() {
  return airToken("--page-air", 0.75);
}

/**
 * A page's bottom margin (D238): only as much as keeps the last line's
 * descenders off whatever stands at the foot - the window's edge, the
 * count's line, a bar's border - and no more. The first cuts kept a strip
 * the bars' height under every page, and on the Boox it read as three or
 * four empty lines (Michał's photos, 2026-09-17).
 *
 * @returns {number}
 */
function pageFootAir() {
  return airToken("--page-foot-air", 0.5);
}

/**
 * The strip of the window a page's lines stand in: the readable band less
 * the margins, and under the bookmark tab - which hangs below the bar,
 * folded or not, over the first line's right end (the same smoke: "key"
 * read as "ke[v]h"). Under the bar alone, never under an open sheet: the
 * Aa panel and the menu hang over the text and leave the pages as they
 * are. Its top is also the first page's top in the flow: the chrome stands
 * at the document's head, stuck, so its edge in the window is its edge in
 * the flow before anything has scrolled. Its foot is a small margin above
 * whatever actually stands lowest in the window, measured off it (D238):
 * the page's foot strip - the count's one line when the setting shows it,
 * the phone's safe area alone otherwise - or a bar standing up, the
 * voice's or the pen's. A bar shortens the band, then, and the pages are
 * cut again for it; the page being read keeps its first line through that
 * (`pagesNow`, the anchor), so what the reader sees is the last lines
 * going behind the curtain, never the text moving. `floor` is the edge of
 * what stands lowest - where the curtain has nothing left to cover.
 *
 * @returns {{ top: number, bottom: number, floor: number }}
 */
function pageBand() {
  const band = readableBand(barFold());
  let top = band.top;
  if (chromeTab !== null && !chromeTab.hidden) {
    const edge = chromeTab.getBoundingClientRect().bottom;
    if (edge > top) top = edge;
  }
  top += pageAir();
  return { top, bottom: Math.max(top, band.bottom - pageFootAir()), floor: band.bottom };
}

/** The band's height last handed to the stylesheet, in whole pixels. */
let pictureBand = -1;

/**
 * The tallest a picture may stand on a page: the band itself, handed to the
 * stylesheet as `--page-band-h` (reader.css caps `img` and `video` by it).
 * A picture is one line to the cutter, and a line taller than the band can
 * only be cut at the page's edge - so a picture has to fit the band it is
 * shown in, exactly, whatever that band is.
 *
 * The stylesheet's own arithmetic could not say it: its cap counted the
 * window less the bar, and the band is shorter than that by the bookmark
 * tab under the bar, the two margins and whatever stands at the foot - the
 * count's strip, the voice's bar, the pen's. A cover sized by it came out
 * some forty pixels taller than the page, and was cut in two at every
 * window's height: cut from the head its last lines opened the next page,
 * and cut back from the page being read (D238) its first lines stayed on
 * the head's page and the rest opened mid-picture (Michał's report from the
 * Boox and the emulator, 2026-09-21).
 *
 * Written only when the whole pixel moves: the pages are asked for on every
 * scroll, and a custom property rewritten each time would restyle the
 * document each time. Rounded down, so a picture at the cap still fits a
 * band of a fractional height. A band of nothing is left to the
 * stylesheet's fallback.
 *
 * @param {number} height the band's height, CSS pixels
 * @returns {boolean} whether the cap moved, and the document with it
 */
function fitPictures(height) {
  const whole = Math.floor(height);
  if (whole <= 0 || whole === pictureBand) return false;
  pictureBand = whole;
  document.documentElement.style.setProperty("--page-band-h", `${whole}px`);
  return true;
}

/**
 * The blocks of the flow between the stuck chrome and the document's end,
 * in order: everything under the page's box that stands in the flow - the
 * part pager, the note over a book's language, the article's header pieces
 * and the content's own blocks, the pager and the action row under the
 * text - with the fixed and the stuck pieces left out, whose rects say
 * nothing about the flow. The boxes that only hold the flow (the page, the
 * article, the content) are opened, not counted: counted, the page would
 * be one block, and every cut would walk every line of the text. Hidden
 * rows measure as nothing and are dropped by the cutter.
 *
 * @returns {Element[]}
 */
function flowBlocks() {
  /** @type {Element[]} */
  const blocks = [];
  /**
   * @param {Element} box
   * @param {boolean} placed whether the children may be positioned out of
   *   the flow - true for the body's and the page's own children, never
   *   for the text's blocks, which a style read apiece would slow down
   */
  const open = (box, placed) => {
    for (const child of box.children) {
      if (child === pageMain || child === article || child === contentElement) {
        open(child, child === pageMain);
        continue;
      }
      if (child.tagName === "DIALOG" || child.tagName === "TEMPLATE" || child.tagName === "SCRIPT") continue;
      if (placed) {
        const position = getComputedStyle(child).position;
        if (position === "fixed" || position === "sticky" || position === "absolute") continue;
      }
      blocks.push(child);
    }
  };
  open(document.body, true);
  return blocks;
}

/**
 * The controls a page's edge must never cut through (D245): a button, a
 * chooser, a field, the summary of a fold.
 */
const CONTROLS = new Set(["BUTTON", "SELECT", "TEXTAREA", "INPUT", "SUMMARY"]);

/**
 * Whether a node stands inside a control rather than in the text - a
 * button's word, the glyph drawn beside it. The walk goes up to and
 * including the block itself, because a block can BE a control: the way
 * back to the reading list under the last paragraph is a button of its own.
 *
 * Nothing inside a control is a line, so a block whose whole content is
 * controls has no lines at all, and the cutter moves it onto the next page
 * whole (`pagesOn`, `pagesBack` - the rule a picture already lives by).
 * Until D245 the words in those buttons were lines like any others, and the
 * row of acts under an article came out halved: the frames on one page, the
 * words on the next (Michał's photos, 2026-09-18).
 *
 * @param {Node} node
 * @param {Element} block the block being measured
 * @returns {boolean}
 */
function withinControl(node, block) {
  let at = node instanceof Element ? node : node.parentElement;
  while (at !== null) {
    if (CONTROLS.has(at.tagName)) return true;
    if (at === block) return false;
    at = at.parentElement;
  }
  return false;
}

/**
 * The line boxes of one block, document coordinates, sorted, one box per
 * line: the rects of its text, and of the pictures set in its text, with
 * the boxes of one line - a line runs through several rects wherever an
 * inline element begins - merged into one. Asked only for a block a page's
 * edge cuts.
 *
 * @param {Element} block
 * @returns {import("../lib/reader/pages.js").Box[]}
 */
function lineBoxes(block) {
  /** @type {import("../lib/reader/pages.js").Box[]} */
  const boxes = [];
  const scrolled = window.scrollY;
  const range = document.createRange();
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text) || node.data.trim().length === 0) continue;
    if (withinControl(node, block)) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.height > 0) boxes.push({ top: rect.top + scrolled, bottom: rect.bottom + scrolled });
    }
  }
  for (const picture of block.querySelectorAll("img, svg, video, canvas")) {
    if (withinControl(picture, block)) continue;
    const rect = picture.getBoundingClientRect();
    if (rect.height > 0) boxes.push({ top: rect.top + scrolled, bottom: rect.bottom + scrolled });
  }
  boxes.sort((a, b) => a.top - b.top);
  /** @type {import("../lib/reader/pages.js").Box[]} */
  const lines = [];
  for (const box of boxes) {
    const last = lines[lines.length - 1];
    // Overlapping in height is the same line: a rect beginning above the
    // last line's foot belongs to it (an inline element's box, a taller
    // glyph); one beginning at or under it is the next line.
    if (last !== undefined && box.top < last.bottom - 1) {
      last.top = Math.min(last.top, box.top);
      last.bottom = Math.max(last.bottom, box.bottom);
    } else {
      lines.push({ top: box.top, bottom: box.bottom });
    }
  }
  return lines;
}

/**
 * The first line of the page turned to, kept as a place in the text
 * (D238): the block it stands in and, for a line inside the block, the text
 * node and the offset of the line's first character. Measured again when
 * the pages have to be cut again for the same document, so the page keeps
 * its first line whatever moved: a bar standing up only shortens the band,
 * and the line's coordinate holds; the bar folded away, a picture arrived
 * or the type resized re-wrap the text, and the line is found again where
 * its words went. Nothing for a page opening on a block's own top edge but
 * the block; for a page opening on a picture's line, the picture itself -
 * the line has no character, and the first one under it is the next line's
 * (`pictureOpening`, `lib/reader/pages.js`). Nothing when the line cannot
 * be pinned to either (a page cut inside a picture): then the next cut runs
 * from the head, as every cut did before the anchor existed.
 *
 * @type {{ block: Element, node: Text | null, offset: number, picture?: Element } | null}
 */
let pageAnchor = null;

/**
 * Whether a pointer is down on the page - a hold, a stroke, a handle's
 * drag. The pages are never cut again under a finger (D238): with the
 * anchor nothing would move, but the curtain would, and a curtain jumping
 * under a stretching selection is the gesture losing its end. A cut asked
 * for meanwhile waits for the lift (`settleWanted`).
 */
let pointerHeld = false;
let settleWanted = false;

/**
 * Whether the table has to be cut again although nothing it was keyed on
 * has measurably changed yet - the Aa panel about to re-wrap the text, the
 * count's line about to stand at the foot. Kept rather than dropped, so the
 * re-cut still has the page being read to begin from (D238).
 */
let pagesStale = false;

/**
 * Keeps the page's first line as a place in the text (`pageAnchor`).
 *
 * @param {PageTable} pages
 * @param {number} page
 */
function keepPageAnchor(pages, page) {
  pageAnchor = null;
  const top = pages.tops[page];
  if (top === undefined) return;
  // The block the page opens in: the one whose box holds the page's top,
  // or begins on it.
  const at = pages.boxes.findIndex((box) => box.top <= top + 1 && box.bottom > top + 1);
  const block = pages.blocks[at];
  const box = pages.boxes[at];
  if (block === undefined || box === undefined) return;
  if (box.top >= top - 1) {
    pageAnchor = { block, node: null, offset: 0 };
    return;
  }
  const found = lineStartIn(block, top);
  const picture = pictureOn(block, top, found);
  if (picture !== null) pageAnchor = { block, node: null, offset: 0, picture };
  else if (found !== null) pageAnchor = { block, node: found.node, offset: found.offset };
}

/**
 * The picture standing alone on the line at `top` - a page's first line -
 * or null when that line is a line of words (`pictureOpening`, where the
 * rule is). Asked at every turn, and cheap: one box for each picture of the
 * block and one for the character `lineStartIn` has just found.
 *
 * @param {Element} block
 * @param {number} top the line's top, document coordinates
 * @param {{ node: Text, offset: number } | null} found the first character
 *   at or under the line
 * @returns {Element | null}
 */
function pictureOn(block, top, found) {
  const scrolled = window.scrollY;
  /** @type {Element[]} */
  const pictures = [];
  for (const picture of block.querySelectorAll("img, svg, video, canvas")) {
    // The glyph drawn in a button is no line of the text (D245).
    if (!withinControl(picture, block)) pictures.push(picture);
  }
  let text;
  if (found !== null) {
    const range = document.createRange();
    range.setStart(found.node, found.offset);
    range.setEnd(found.node, found.offset + 1);
    const rect = range.getClientRects()[0];
    if (rect !== undefined) text = rect.top + scrolled;
  }
  const at = pictureOpening(
    top,
    pictures.map((picture) => {
      const rect = picture.getBoundingClientRect();
      return { top: rect.top + scrolled, bottom: rect.bottom + scrolled };
    }),
    text,
  );
  return at === null ? null : (pictures[at] ?? null);
}

/**
 * The first character of the line standing at `top` inside a block: the
 * first text node with a box on or under that line, and in it the first
 * character whose box stands there. A node's characters never climb back
 * up the page, so the edge is found by halves - a handful of boxes asked
 * for, whatever the paragraph's length.
 *
 * @param {Element} block
 * @param {number} top the line's top, document coordinates
 * @returns {{ node: Text, offset: number } | null}
 */
function lineStartIn(block, top) {
  const scrolled = window.scrollY;
  const range = document.createRange();
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text) || node.length === 0) continue;
    range.selectNodeContents(node);
    let reaches = false;
    for (const rect of range.getClientRects()) {
      if (rect.height > 0 && rect.top + scrolled >= top - 1) {
        reaches = true;
        break;
      }
    }
    if (!reaches) continue;
    let low = 0;
    let high = node.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      range.setStart(node, mid);
      range.setEnd(node, mid + 1);
      const rect = range.getClientRects()[0];
      // A character with no box - a collapsed space at a line's end - is
      // the line before's.
      if (rect !== undefined && rect.top + scrolled >= top - 1) high = mid;
      else low = mid + 1;
    }
    return { node, offset: low };
  }
  return null;
}

/**
 * Where the kept first line stands now, document coordinates, snapped to
 * the top of its line box the way the cutter measures lines (a character's
 * own box can stand a hair under a taller neighbour's on the same line) -
 * or undefined when nothing is kept, or what was kept is gone.
 *
 * @param {typeof pageAnchor} [kept] the place to measure - the page's own
 *   by default, a position's remembered line at an opening (D303)
 * @returns {number | undefined}
 */
function anchorY(kept = pageAnchor) {
  if (kept === null || !kept.block.isConnected) return undefined;
  const scrolled = window.scrollY;
  if (kept.picture !== undefined) {
    // A picture taken out of the layout since - the pictures hidden (D318) -
    // keeps no place, and the cut runs from the head.
    const rect = kept.picture.getBoundingClientRect();
    return kept.picture.isConnected && rect.height > 0 ? rect.top + scrolled : undefined;
  }
  if (kept.node === null) return kept.block.getBoundingClientRect().top + scrolled;
  if (!kept.node.isConnected || kept.offset >= kept.node.length) return undefined;
  const range = document.createRange();
  range.setStart(kept.node, kept.offset);
  range.setEnd(kept.node, kept.offset + 1);
  const rect = range.getClientRects()[0];
  if (rect === undefined) return undefined;
  const y = rect.top + scrolled;
  const line = lineBoxes(kept.block).find((one) => one.top <= y + 1 && one.bottom > y + 1);
  return line === undefined ? y : line.top;
}

/**
 * The page table as it stands, cut now if nothing usable is kept - or null
 * when the document is not read by pages.
 *
 * Cut again for the same document - the band shortened by a bar or the
 * browser's own bar, lengthened by the bar folding away, the type resized,
 * a picture arrived - the table is cut from the page being read (D238):
 * its first line, found again in the text, opens the same page in the new
 * table, and the pages before it are cut back from there. The window then
 * stands where it stood, and only the curtain moves. Never under a finger:
 * a held pointer gets the table it has, and the cut waits for the lift.
 *
 * @returns {PageTable | null}
 */
function pagesNow() {
  if (!paged()) return null;
  // The foot stands before the band is measured - the band ends above it,
  // and a table cut for a band without it would be a line too long.
  if (pageFooter !== null) pageFooter.hidden = false;
  const band = pageBand();
  const height = Math.max(0, band.bottom - band.top);
  const extent = document.documentElement.scrollHeight;
  const kept = pageTable;
  if (
    kept !== null &&
    !pagesStale &&
    kept.height === height &&
    kept.extent === extent &&
    kept.epoch === epoch
  ) {
    return kept;
  }
  const same = kept !== null && kept.epoch === epoch;
  // Under a finger (D238) and under a bubble (D295) the table it has: the
  // bubble's keyboard shrinks the visual viewport and so the band, and the
  // pages were cut again for the keyboard's band and once more for the
  // band without it - two cuts of the whole part for a band that stood for
  // a few seconds, under an edit box, on an e-ink reader. `settlePage`
  // waits under a bubble anyway; the bubble's leaving settles the page, and
  // the band the keyboard gives back is the one the kept table was cut for.
  if (same && (pointerHeld || bubbleOpen())) {
    settleWanted = true;
    return kept;
  }
  pagesStale = false;
  // With the cut and never before it: the pictures are held to the band the
  // pages are about to be cut for - so nothing resizes under a finger, where
  // the cut itself waits for the lift (above) - and the boxes measured next
  // are the document laid out with them. The extent the table remembers is
  // that document's too, or the next ask would find it changed and cut again.
  const laidOut = fitPictures(height) ? document.documentElement.scrollHeight : extent;
  const blocks = flowBlocks();
  const scrolled = window.scrollY;
  const boxes = blocks.map((block) => {
    const rect = block.getBoundingClientRect();
    return { top: rect.top + scrolled, bottom: rect.bottom + scrolled };
  });
  const anchor = same ? anchorY() : undefined;
  // The first page begins where the band does, before anything has
  // scrolled: under the chrome and its tab, a margin down (`pageBand`).
  const tops = pageTops(
    boxes,
    (index) => {
      const block = blocks[index];
      return block === undefined ? [] : lineBoxes(block);
    },
    height,
    band.top,
    anchor,
  );
  // The page the cut was made from, when it was made from one (D238).
  const from = anchor === undefined ? null : pageAt(tops, anchor);
  pageTable = {
    tops,
    height,
    extent: laidOut,
    epoch,
    blocks,
    boxes,
    anchor: from === null ? null : (tops[from] ?? null),
    shortHead: from !== null && from > 0,
  };
  return pageTable;
}

/**
 * The page on screen: the one the line under the stuck chrome belongs to -
 * or, with the window off any page (the bubble's ride, the text re-wrapped
 * under a re-cut), the page turned to last, which the window goes back to.
 *
 * @param {PageTable} pages
 * @returns {number}
 */
function pageShown(pages) {
  const band = pageBand();
  const under = pageAt(pages.tops, window.scrollY + band.top);
  if (pages.anchor === null || onPage(window.scrollY, pages.tops[under] ?? 0, band.top)) return under;
  return pageAt(pages.tops, pages.anchor);
}

/**
 * Turns to one page of the table: the scroll, and the curtain, in one task.
 * The page turned to is the one the table keeps (`anchor`), and its first
 * line the place the next cut is measured from.
 *
 * How the window moves is the turn's own business (D251, `turnMotion`): a
 * turn asked for by the hand is signalled the way the reader chose - a flash
 * of the band, a smooth scroll - and everything else moves instantly, as
 * every movement in the reader did until now. The theme has no say in it
 * since Michał's call (2026-09-19): it is a look, and the flash is for a
 * panel.
 *
 * @param {PageTable} pages
 * @param {number} page
 * @param {import("../lib/reader/pages.js").TurnReason} [reason] why the
 *   window is moving; a landing somewhere else by default, which is what
 *   every caller but a turn is
 */
function showPageOf(pages, page, reason = "jump") {
  // The first page of a table cut from a page further on is what was left
  // above the pages cut back (D238) - by the cut's own word it "may come up
  // short", and after a change that took room out of the text it came up
  // nearly empty: pictures hidden over a page that had opened under a
  // picture's caption left the title, that caption and a blank sheet
  // (Michał's screenshot, 2026-11-30), and the place remembered on the
  // page after it (D303) brought the same sheet back at every opening.
  // Shown, the first page is cut again from the head - nothing kept, so
  // the cut begins where the text does. Its top is the head's either way,
  // so nothing moves: the page gains the lines it could have held, and the
  // pages after it follow from its foot.
  if (page === 0 && pages.shortHead) {
    pageAnchor = null;
    pagesStale = true;
    pages = pagesNow() ?? pages;
  }
  const top = pages.tops[page];
  if (top === undefined) return;
  const motion = turnMotion({
    effect: settings.reader.turnEffect,
    reduced: lessMotion?.matches === true,
    reason,
    lastFlashAt,
    now: performance.now(),
  });
  // The ink goes up before the turn and comes down after its hold: the band
  // stands black for that beat whatever the compositor makes of the two
  // paints, and nothing about the page's own state waits on a timer.
  if (motion === "flash") flashBand();
  const y = Math.max(0, top - pageBand().top);
  if (motion === "smooth") {
    // The document is the window's scroller (D233), so the engine animates
    // exactly what a turn does anyway: the reading position, the marks, the
    // pins and the bubble know nothing about it. The curtain is drawn only
    // while the window stands on a page, so it goes out for the scroll and
    // comes back when the window settles.
    scrollTo({ top: y, left: 0, behavior: "smooth" });
    settleAfterSmooth();
  } else {
    // The scroll arms the position save like any other.
    scrollTo(0, y);
  }
  pages.anchor = top;
  keepPageAnchor(pages, page);
  refreshCurtain();
  // A range being stretched under a held pointer grows onto the page just
  // turned to (D239) - read again at the pointer, which stands over other
  // words now, in the same task as the turn: one refresh. Nothing while no
  // stretch is on.
  restretch();
}

/**
 * Whether the system asked for less motion. Kept as the query itself rather
 * than its answer: the switch is flipped mid-reading on a phone, and a
 * boolean read at load would be the wrong one from then on.
 */
const lessMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;

/** When the band last flashed - the clock `flashAllowed` keeps us honest by. */
let lastFlashAt = -Infinity;

/** The clock that takes the ink down. */
let flashTimer = 0;

/**
 * The reading band in ink for a beat (D251): the one extra frame an e-ink
 * panel draws well, and the signal Kindle and Kobo turn their pages with.
 * The band alone - the bar, the foot's strip and the page count stay as
 * they are: less surface to refresh, and less to tire an eye that is
 * reading, not watching.
 */
function flashBand() {
  if (pageFlash === null) return;
  lastFlashAt = performance.now();
  const band = pageBand();
  pageFlash.style.top = `${Math.round(band.top)}px`;
  pageFlash.style.height = `${Math.max(0, Math.round(band.bottom - band.top))}px`;
  pageFlash.hidden = false;
  window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => {
    if (pageFlash !== null) pageFlash.hidden = true;
  }, FLASH_HOLD_MS);
}

/**
 * How long after a smooth turn the window is squared with its page without
 * `scrollend` having said so. The event is Gecko's and Blink's; WebKit
 * sends none, and the curtain would then wait for the next turn to come
 * back - which it could afford while every scroll was instant, and cannot
 * now. Longer than any engine's own scroll (about 150-300ms), short enough
 * that nobody reads a page without its curtain.
 */
const SMOOTH_SETTLE_MS = 600;

/** The clock above. Restarted by each turn, so a flick through pages settles once. */
let smoothSettleTimer = 0;

function settleAfterSmooth() {
  window.clearTimeout(smoothSettleTimer);
  smoothSettleTimer = window.setTimeout(() => settlePage(), SMOOTH_SETTLE_MS);
}

/**
 * A turn: the next page, the one before, either end - and past a part's
 * last page the next part of the book, past its first page the last page
 * of the part before, the way a book's pages run on across its parts. The
 * turn on past the last page counts the part as read to its end (D209:
 * arriving counts, the way the Next under the text does), and an article's
 * last page is where an article ends.
 *
 * @param {import("../lib/reader/paging.js").PageTurn} turn
 * @param {import("../lib/reader/pages.js").TurnReason} [reason] what asked
 *   for it (D251); the hand by default, because that is who turns pages -
 *   the edge of a stretched range says so itself. Either end of the text is
 *   a landing however it was asked for: a signal saying "the page turned"
 *   over a jump of forty pages would be a lie.
 */
function turnPage(turn, reason = "turn") {
  const pages = pagesNow();
  if (pages === null) return;
  const target = turnTarget(pages.tops, pageShown(pages), turn);
  if (target !== null) {
    readerMoved = true;
    showPageOf(pages, target, turn === "first" || turn === "last" ? "jump" : reason);
    return;
  }
  const book = shown;
  if (book === null || book.origin !== "book") return;
  if (turn === "down" && book.segmentIndex < book.segmentCount - 1) {
    countFinished();
    turnSegment(1);
  } else if (turn === "up" && book.segmentIndex > 0) {
    void openBook(book.url, book.segmentIndex - 1, { end: true });
  }
}

/**
 * The page a document coordinate stands on, turned to - the landing every
 * scroll the reader makes takes when the document is read by pages. False
 * when it is not, and the caller scrolls its own way.
 *
 * @param {number} docY
 * @returns {boolean}
 */
function landOnPageOf(docY) {
  const pages = pagesNow();
  if (pages === null) return false;
  showPageOf(pages, pageAt(pages.tops, docY));
  return true;
}

/**
 * The last page of the part just rendered (D233): where a turn back from
 * the next part's first page lands. False when the document is not read
 * by pages, and the opener falls back to the reading position.
 *
 * @returns {boolean}
 */
function landOnLastPage() {
  const pages = pagesNow();
  if (pages === null) return false;
  showPageOf(pages, pages.tops.length - 1);
  return true;
}

/**
 * The same landing for a scrolled book (D270): the step back to the earlier
 * text opens the stretch before at its END, where that text left off, with
 * the step on with the reading under its last line - not at its first line
 * a quarter of an hour further back, which is where the pager's Previous
 * used to land. As far down as the window goes; instant, like every landing
 * here.
 *
 * @returns {boolean}
 */
function landAtEnd() {
  scrollTo(0, document.documentElement.scrollHeight);
  return true;
}

/**
 * The spoken sentence kept on its page (D233, `read-aloud.js`): nothing
 * while a line of it stands on the page shown - a sentence straddling the
 * page's head is read from its start with its head behind the curtain - and
 * a turn to its first line's page when none does. True whenever the
 * document is read by pages, so the voice never scrolls a paged document
 * into its band.
 *
 * @param {Range} range
 * @param {"sentence" | "word"} kind the sentence being begun, or the word
 *   being spoken - which never turns the page back (`revealTarget`)
 * @returns {boolean}
 */
function revealOnPage(range, kind) {
  const pages = pagesNow();
  if (pages === null) return false;
  const shownPage = pageShown(pages);
  const scrolled = window.scrollY;
  /** @type {number[]} */
  const lines = [];
  for (const rect of range.getClientRects()) {
    if (rect.height > 0) lines.push(rect.top + scrolled);
  }
  const top = pages.tops[shownPage] ?? 0;
  // The window shown off its page - a scroll that was not a turn - goes to
  // the sentence's page outright; on a page, the rule decides (`pages.js`):
  // a sentence with a line on the page shown is read where it stands, and
  // a word turns the page on, never back.
  if (!onPage(scrolled, top, pageBand().top)) {
    const first = lines[0];
    if (first !== undefined && kind === "sentence") {
      readerMoved = true;
      showPageOf(pages, pageAt(pages.tops, first), "speech");
    }
    return true;
  }
  const target = revealTarget(pages.tops, shownPage, lines, kind === "word");
  // The voice turns its own pages (D251): no flash, because a page nobody
  // is looking at flashing is a refresh a minute for nothing, and no smooth
  // scroll, because the voice reads on while it runs.
  if (target !== null) {
    readerMoved = true;
    showPageOf(pages, target, "speech");
  }
  return true;
}

/**
 * The window squared with the page it shows: the page under the line at
 * the top of the screen, turned to unless the window stands on it already.
 * Taken after every scroll that was not a turn - the layout switched under
 * a scrolled document, a hash the browser jumped to, the bubble's scrolling
 * undone as it left - and never while a bubble stands: its scrolling is
 * deliberate, keeping its edit box above the keyboard (D97) or making room
 * for itself (D138), and the page waits for it to leave.
 */
function settlePage() {
  // Not under a finger (D238): the lift settles the page.
  if (pointerHeld) {
    settleWanted = true;
    return;
  }
  const pages = pagesNow();
  if (pages === null) {
    refreshCurtain();
    return;
  }
  if (bubbleOpen()) {
    refreshCurtain();
    return;
  }
  const page = pageShown(pages);
  const top = pages.tops[page] ?? 0;
  if (onPage(window.scrollY, top, pageBand().top)) refreshCurtain();
  else {
    showPageOf(pages, page);
    windowStands();
  }
}

/**
 * The window squared after the text was laid out anew under it. Wherever
 * that left it - on its page, at the end of a text grown shorter, moved by
 * the browser to keep its line in place - the reader did not move (D368).
 */
function settleLayout() {
  settlePage();
  windowStands();
}

/**
 * The curtain and the page count, as they stand for the window's position:
 * the curtain over the foot of the page shown - and only while the window
 * stands on a page, because shown off its top the page's foot is somewhere
 * else - and the count: the page shown out of the document's pages, or over
 * a long book how much of the whole book is read, in percent (D273) - said in
 * three places (D238): at the foot, where the stylesheet shows it only
 * when the setting asks (off, the foot is the phone's safe area alone);
 * in the bar beside the brand while the foot keeps none, on a screen wide
 * enough (the stylesheet again); and for a screen reader always, in the
 * live region, whatever the eye is shown. All gone when the document is
 * not read by pages.
 */
function refreshCurtain() {
  if (pageCurtain === null || pageHead === null || pageFooter === null) return;
  const reading = paged();
  // The foot stands before the band is measured: the band ends above it.
  pageFooter.hidden = !reading;
  const pages = pagesNow();
  if (pages === null) {
    pageCurtain.hidden = true;
    pageHead.hidden = true;
    if (pageCount !== null) pageCount.hidden = true;
    if (pageLive !== null && pageLive.textContent !== "") pageLive.textContent = "";
    dressMarkPins();
    return;
  }
  const band = pageBand();
  // The head's curtain: from the window's top down to the first line's
  // stand, over the margin and the strip under the tab, where the page
  // before would otherwise show its tail. Drawn whatever the window's
  // position - a page shown off its top shows text there too.
  pageHead.hidden = false;
  pageHead.style.height = `${band.top}px`;
  const page = pageShown(pages);
  const top = pages.tops[page] ?? 0;
  // The curtain runs down to the window's foot, under the foot's strip or a
  // bar; what decides whether there is anything to cover is that edge, not
  // the page's bottom margin above it.
  const cover = onPage(window.scrollY, top, band.top)
    ? curtainTop(pages.tops, page, window.scrollY, band.floor)
    : null;
  pageCurtain.hidden = cover === null;
  if (cover !== null) pageCurtain.style.top = `${cover}px`;
  // What is counted (D273): the page out of the pages where that is the
  // whole document's truth, the percent of the whole book over a long book -
  // whose pages here are one stretch's, and would start again from one at
  // every stretch (`pageFootCount`).
  const counted = pageFootCount({
    page,
    pages: pages.tops.length,
    segment:
      shown !== null && shown.origin === "book"
        ? { index: shown.segmentIndex, count: shown.segmentCount }
        : null,
  });
  const said =
    counted.kind === "percent"
      ? t("reader_percent", counted.percent.toLocaleString())
      : `${counted.page.toLocaleString()} / ${counted.pages.toLocaleString()}`;
  if (footCount !== null && footCount.textContent !== said) footCount.textContent = said;
  if (pageCount !== null) {
    pageCount.hidden = settings.reader.pageNumber;
    if (pageCount.textContent !== said) pageCount.textContent = said;
  }
  if (pageLive !== null) {
    // Written only on a change: a live region repeats whatever is written
    // into it, and the curtain is refreshed on every scroll.
    const spoken =
      counted.kind === "percent"
        ? t("reader_page_book_percent", counted.percent.toLocaleString())
        : t("reader_page_of", [counted.page.toLocaleString(), counted.pages.toLocaleString()]);
    if (pageLive.textContent !== spoken) pageLive.textContent = spoken;
  }
  // The active mark's pins, on this page or not (D239).
  dressMarkPins();
}

/**
 * A click or a tap that found nothing to put away (`reading.js`): read by
 * pages, the outer thirds of the window turn the page - the way every
 * e-reader turns, and the way the pen's hand stays free, because with the
 * pen in the hand every tap is the marker's and never reaches here. Not
 * from a press on anything that answers presses itself - a button, a live
 * link, a pager, a bar, the chrome, the dimmed page under an open panel -
 * and not from the press that closed a panel or a footnote: a press that
 * found something to close has done its work.
 *
 * Whether a tap turns the page at all is the setting's (D250), and the
 * hand's signature decides whether this one was meant: a tap turns only
 * when it was brief, still, a fingertip's contact, alone and away from the
 * edges, all of which is read from the pointer the page kept itself
 * (`lastTap`) rather than from the point below - that is where the finger
 * lifted, and a zone is read from where it landed. The swipe has a road of
 * its own (`swipeTurn`), because no mouse event is left behind by a touch
 * that travels.
 *
 * @param {number} x where the press ended - unused here, and see above
 * @param {number} y
 * @param {EventTarget | null} target
 */
function onBareTap(x, y, target) {
  if (!paged() || markerOn || pressHadWork || roomShown !== null) return;
  // A picture before the list: one that is a link too is a picture here.
  if (target instanceof Element && target.closest(PICTURE_PRESS) !== null) {
    if (!turnsOverPicture()) return;
  } else if (target instanceof Element && target.closest(TURN_STOPS) !== null) return;
  const turn = tappedTurn();
  if (turn !== null) turnPage(turn);
}

/**
 * The turn the tap just made asks for, or null: where taps do not turn
 * pages, where the tap is none this page can answer for, and where its
 * signature or its place says it was not meant as one (`tapIntent`).
 */
function tappedTurn() {
  if (touchTurnNow() !== "zones") return null;
  const tap = lastTap();
  return tap === null ? null : tapIntent(tap);
}

/**
 * Whether the press now ending on a picture is a turn of the page and not
 * the picture's (D404): a finger on the left or right third of the page,
 * where taps turn it, over a picture that stands large. Such a picture can
 * be the whole of its page, and a reader who turns pages there with a thumb
 * would open it, close it and open it again, and never get past it. A small
 * one is a target of its own and leaves the thirds free around it; a mouse
 * aims at what it presses, and the picture's cursor says what that does.
 *
 * Asked twice for one press - by the tap, which turns, and by the click
 * after it, which opens - so the two cannot both answer it.
 */
function turnsOverPicture() {
  if (!paged() || effectivePictures(settings.reader) !== "large") return false;
  return lastTap()?.pointerType === "touch" && tappedTurn() !== null;
}

/**
 * What a press on it is about itself, and never about turning the page: a
 * button, a live link, a field, a pager, a bar, the chrome, the dimmed page
 * under an open panel. Read by both roads into a turn - the bare tap's and
 * the swipe's - so the two can never drift apart.
 */
const TURN_STOPS =
  "button, a[href], input, select, textarea, summary, dialog, .reader-chrome, .panel-scrim, .speech-bar, .mark-bar, .pager, .article-actions, .note-popover, #mark-note-badges";

/**
 * A picture that answers a press: one that is shown - while pictures are
 * small (D318), and since D404 while they are large as well. A tap on it
 * opens it over the window and must not also turn the page it stands on
 * (`turnsOverPicture` has the one exception). Asked by the tap alone and
 * kept off the list above: a swipe that began over a picture is still a
 * swipe - a finger that travels opens nothing, and a picture is too much of
 * the page to be a place where turning it stops working.
 */
const PICTURE_PRESS = ':root:not([data-reader-pictures="hidden"]) #content img[src]';

/**
 * A swipe, read at the pointer's own lift (D250) - which is the only place
 * it can be read at all: a touch that travels is a pan as far as a browser
 * is concerned, and neither Blink nor Gecko leaves the compatibility mouse
 * events behind it that a bare tap is heard by. So the guards `reading.js`
 * applies to a tap are applied here instead, and they are the same ones:
 * not with the pen in hand, not under a room or an open panel, not on
 * anything that answers presses itself, and not while a range is being
 * stretched - a selection drawn along a line travels sideways exactly like
 * a swipe. A finger that landed on the bubble is scrolling its list, or
 * resting on it, and turns nothing (D285); one that landed on the text with
 * a bubble open is reading on, and the bubble closes with the page it stood
 * on - unlike the tap in the thirds, which could mean either "close" or
 * "turn" and so only closes.
 *
 * @param {import("../lib/reader/pages.js").TapSignature} tap
 * @param {EventTarget | null} target what the pointer landed on
 * @param {boolean} sideways whether the slide to the left and right turns
 *   pages - the swipe setting - or only the drag up and down (D279)
 */
function swipeTurn(tap, target, sideways) {
  if (!paged() || markerOn || pressHadWork || roomShown !== null || stretching) return;
  if (bubbleOwns(target)) return;
  if (target instanceof Element && target.closest(TURN_STOPS) !== null) return;
  const turn = swipeIntent(tap, sideways);
  if (turn === null) return;
  if (bubbleOpen()) dismiss();
  turnPage(turn);
}

/**
 * What a finger does on this page right now (D250): the hand's choice the
 * moment it exists, and while none does, the answer the window's width gave
 * the first time this reading asked.
 *
 * Asked once rather than at every gesture, and this is the whole of the
 * difference: with nothing chosen, a phone turned on its side crosses the
 * width the default is drawn at, and the gesture would change under the hand
 * in the middle of a page. The first turn of a reading settles it, and it
 * stands until the reading is opened again - or until a setting is written,
 * which is what `adoptConfig` clears this for: a choice answers at once, and
 * a choice cleared lets the width speak again.
 *
 * Nothing is stored either way. A value written into the settings at install
 * would be a choice nobody made - and would freeze the default for that
 * profile, the way D249 found the page count frozen on the test devices.
 *
 * @returns {"zones" | "swipe" | "off"}
 */
function touchTurnNow() {
  const chosen = settings.reader.touchTurn;
  if (chosen !== null) return chosen;
  gestureNow ??= effectiveTouchTurn(settings.reader, window.innerWidth);
  return gestureNow;
}

/** The width's answer, kept for this reading. Null until the first gesture asks. */
/** @type {"zones" | "swipe" | "off" | null} */
let gestureNow = null;

/**
 * Whether the pointer on the glass is stretching a range (D239): a hold's
 * drag, a handle, the pen's stroke. Cleared when a pointer lands and set by
 * the gesture's own `onStretch`, so the swipe read at the lift can tell a
 * page being turned from a selection being drawn.
 */
let stretching = false;

/**
 * Where the pointer carrying the gesture landed (D294): what a stay at the
 * window's edge is measured from (`edgeReached`) - a stretch has to have
 * travelled toward the edge from here before the edge turns the page. The
 * first pointer down, so a second finger resting on the glass mid-gesture
 * does not move it.
 *
 * @type {{ x: number, y: number } | null}
 */
let pressPoint = null;

/**
 * The pointers on the glass, by `pointerId`: when and where each landed,
 * how wide its contact was, and what kind of pointer it is (D250).
 *
 * Read here rather than handed down from `reading.js`, which knows a tap
 * only as the compatibility mouse event a touch leaves behind - one event,
 * at the point the finger lifted, with no contact size, no pointer kind and
 * no clock of its own. The page that turns pages is the one that has to
 * know; every other page keeps the hook exactly as it was.
 *
 * @type {Map<number, { type: string, at: number, x: number, y: number, blob: number, target: EventTarget | null }>}
 */
const pointersDown = new Map();

/**
 * When each of the last pointers landed, the newest last - what answers
 * "was this contact alone?" after the contact beside it has already lifted.
 * Trimmed by time, so a finger resting through a chapter never grows it.
 *
 * @type {{ id: number, at: number }[]}
 */
let pointerDowns = [];

/** The pointer that lifted last, and its signature. */
/** @type {import("../lib/reader/pages.js").TapSignature | null} */
let liftedTap = null;

/** The blob sizes measured so far, until the test is trusted or dropped. */
/** @type {number[]} */
const blobSamples = [];
/** Whether the device's contact sizes mean anything - decided once. */
let blobReal = false;
let blobSettled = false;

/**
 * How long a lifted pointer stands for the bare tap that follows it. The
 * compatibility mouse events of a touch arrive in the same beat; anything
 * older belongs to another gesture, or to a press this page never saw
 * (a key that activated a control, a click a script made).
 */
const TAP_STALE_MS = 1000;

/** How long a landing is remembered for the sake of the one beside it. */
const DOWN_MEMORY_MS = 4000;

/**
 * The signature of the gesture the bare tap now being answered came from,
 * or null when there is none fresh enough to answer for it.
 *
 * @returns {import("../lib/reader/pages.js").TapSignature | null}
 */
function lastTap() {
  const tap = liftedTap;
  if (tap === null || performance.now() - tap.upAt > TAP_STALE_MS) return null;
  return tap;
}

document.addEventListener(
  "pointerdown",
  (event) => {
    // Only real touches are measured (`blobTrusted`): a mouse reports a
    // pixel by definition, and one desktop click would drop the test for
    // the whole session on a device that has both.
    if (!blobSettled && event.pointerType === "touch") {
      blobSamples.push(Math.max(event.width, event.height));
      if (blobSamples.length >= BLOB_SAMPLES) {
        blobReal = blobTrusted(blobSamples);
        blobSettled = true;
      }
    }
    // The landing a stay at the edge is measured from (D294): the first
    // pointer's, so a second finger resting on the glass mid-gesture does
    // not move it.
    if (pointersDown.size === 0) pressPoint = { x: event.clientX, y: event.clientY };
    // A gesture begins as nobody's: the stretch says for itself when the
    // hold takes and the range starts moving under the finger.
    stretching = false;
    const at = event.timeStamp;
    pointersDown.set(event.pointerId, {
      type: event.pointerType,
      at,
      x: event.clientX,
      y: event.clientY,
      blob: Math.max(event.width, event.height),
      target: event.target,
    });
    pointerDowns = pointerDowns.filter((one) => at - one.at <= DOWN_MEMORY_MS);
    pointerDowns.push({ id: event.pointerId, at });
  },
  { capture: true, passive: true },
);

document.addEventListener(
  "pointerup",
  (event) => {
    const down = pointersDown.get(event.pointerId);
    pointersDown.delete(event.pointerId);
    if (down === undefined) return;
    // The clock is the events' own (`timeStamp`), never the handler's: on a
    // busy e-ink device a listener can run long after the finger lifted,
    // and a contact time measured then would refuse good taps.
    const size = blobReal ? down.blob : null;
    liftedTap = {
      pointerType: down.type,
      downAt: down.at,
      upAt: event.timeStamp,
      dx: event.clientX - down.x,
      dy: event.clientY - down.y,
      width: size,
      height: size,
      x: down.x,
      y: down.y,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      otherPointers: pointerDowns.filter((one) => one.id !== event.pointerId).map((one) => one.at),
    };
    // The swipe is answered here, where the gesture actually ends; the tap
    // waits for `reading.js` to say the press had nothing to put away. The
    // drag up and down - a hand's scrolling habit - turns pages in both
    // touch settings, the slide sideways in the swipe's own (D279).
    // Over a picture shown over the window (D319) a finger that travels
    // steps through the document's pictures - whatever the setting says
    // about pages: nothing here can be selected or scrolled, so the slide
    // means one thing. Not from the foot, whose buttons are pressed.
    if (galleryOpen()) {
      const turn = swipeIntent(liftedTap, true);
      const onFoot = down.target instanceof Element && down.target.closest(".picture-foot") !== null;
      if (turn !== null && !onFoot) void stepGallery(turn === "down" ? "next" : "previous");
      return;
    }
    const gesture = touchTurnNow();
    if (gesture !== "off") swipeTurn(liftedTap, down.target, gesture === "swipe");
  },
  { capture: true, passive: true },
);

// A pointer the browser took away - a pan, a system gesture - ended no
// gesture of ours, and must not stand for the next bare tap either.
document.addEventListener(
  "pointercancel",
  (event) => {
    pointersDown.delete(event.pointerId);
    liftedTap = null;
  },
  { capture: true, passive: true },
);

// The window losing focus mid-gesture: the lift will land somewhere else.
window.addEventListener("blur", () => {
  pointersDown.clear();
  liftedTap = null;
});

/**
 * Whether the press now ending had something to close when it began: a
 * panel, a footnote, the active mark's toolbar. Read at `pointerdown`,
 * before the closers on the same event do their closing, and asked by the
 * bare tap at `mouseup`, by which time everything looks closed.
 */
let pressHadWork = false;

/**
 * Whether the pen was in the hand when the press now ending began (D318).
 * Read at `pointerdown` for the reason above: a press on bare ground puts
 * the pen down before its click arrives, and a click that asked `markerOn`
 * then would find the pen already away - and open a picture on the
 * very press that was the marker's.
 */
let pressWithPen = false;

document.addEventListener(
  "pointerdown",
  () => {
    pressHadWork = anyPanelOpen() || noteMarkShown !== null || activeMark !== null;
    pressWithPen = markerOn;
  },
  { capture: true, passive: true },
);

/** When the wheel last turned a page - the cooldown's clock. */
let wheelTurnedAt = -Infinity;

// The wheel turns pages the way it scrolls: a notch on, a notch back, a
// flick one page and not a chapter (`wheelTurn`, with its cooldown). Not
// over the chrome or a dialog, whose own lists scroll under the wheel, and
// not over the bubble (D285): its list scrolls under the wheel the way it
// does in the scroll layout, and at the list's end, or over a bubble with no
// list, nothing happens - the cursor rests on a bubble often, and a page
// turned under it would run away from the eye. Over the text the wheel
// turns the page and closes the bubble first: the turn takes the phrase out
// of the window, and a bubble left open over a page nobody can see is a
// bubble nothing can settle the page under (`settlePage`). The closed shadow
// root retargets every event out of the bubble to its host.
document.addEventListener(
  "wheel",
  (event) => {
    if (!paged() || roomShown !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    if (bubbleOwns(target)) return;
    if (target !== null && target.closest(".reader-chrome, dialog, .speech-bar, .mark-bar, .note-popover") !== null) return;
    const now = performance.now();
    const turn = wheelTurn(
      { deltaX: event.deltaX, deltaY: event.deltaY, ctrl: event.ctrlKey },
      now,
      wheelTurnedAt,
    );
    if (turn === null) return;
    wheelTurnedAt = now;
    // Never mid-stretch (D239): the wheel turned under a range being dragged
    // is how the range grows onto the next page.
    if (bubbleOpen() && !stretching) dismiss();
    turnPage(turn);
  },
  { passive: true },
);

// A turn to the page under the fold or the curtain; the curtain follows
// every scroll (the bubble's, the browser's), so a page shown off its top
// never wears the wrong curtain - and once the scroll ends, a scroll that
// was not a turn squares with the page (`scrollend`: Gecko and Blink; an
// engine without it keeps the curtain right and squares on the next turn).
// On the document in the capture phase, for the reason the position save's
// listener gives: the clipped root hands Firefox's viewport scrolls to an
// element.
document.addEventListener("scroll", () => refreshCurtain(), { capture: true, passive: true });
document.addEventListener("scrollend", () => settlePage(), { capture: true, passive: true });

// The window resized, the browser's bar slid in or out (the visual
// viewport), a picture arrived, the type grew: the pages are cut again on
// the next ask - from the page being read (D238), so its first line stays
// - and the window squares with that page.
window.addEventListener("resize", () => settleLayout());
window.visualViewport?.addEventListener("resize", () => settlePage());
new ResizeObserver(() => settleLayout()).observe(document.body);
// The notice's height for the lists' scroll padding (page.css): none while
// it is hidden, which the observer reports as well.
if (notice !== null) {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--notice-h", `${Math.round(notice.getBoundingClientRect().height)}px`);
  }).observe(notice);
}
// A bar standing up or down at the foot - the voice's, the pen's - shortens
// or lengthens the band without touching the body's box: read by pages the
// body keeps its own screen of padding whatever stands at the foot, so the
// observer above never hears it, and the last line ran on under the pen's
// toolbar (Michał's smoke, 2026-09-17). The bars are watched themselves.
const barWatcher = new MutationObserver(() => settlePage());
for (const bar of [speechBar, markBar]) {
  if (bar !== null) barWatcher.observe(bar, { attributes: true, attributeFilter: ["hidden"] });
}

// A pointer down and up (D238): the pages are never cut again under a
// finger, and a cut asked for meanwhile - the pen's bar standing up from a
// stroke, the browser's bar sliding - lands on the lift. The window losing
// the pointer altogether counts as a lift, or a settle could wait forever.
document.addEventListener(
  "pointerdown",
  () => {
    pointerHeld = true;
  },
  { capture: true, passive: true },
);
function onPointerLift() {
  // A turn armed at the edge dies with the pointer (D239), whatever the
  // gesture said - the gesture's own end says it too, but a lift the
  // gesture never heard of must not leave a timer running.
  disarmEdge();
  if (!pointerHeld) return;
  pointerHeld = false;
  pointerLiftedAt = performance.now();
  awaitInstallCalm();
  if (!settleWanted) return;
  settleWanted = false;
  settlePage();
}
document.addEventListener("pointerup", onPointerLift, { capture: true, passive: true });
document.addEventListener("pointercancel", onPointerLift, { capture: true, passive: true });
window.addEventListener("blur", onPointerLift);

/**
 * The page turned from the window's edge while a range is being stretched
 * (D239): a hold's drag, a handle's drag or the pen's stroke reaching the
 * foot of the page - the curtain, the margin, the foot's strip, a bar (the
 * pointer is captured, so the bar hears nothing) - or its head turns the
 * page under the finger, the way Kindle, Apple Books and KOReader turn
 * theirs, and the range grows onto the new page. The document is the
 * window's scroller (D233), so a range across the page's edge already
 * exists - the wheel proved it mid-drag; what was missing was the turn
 * inside the gesture. Nothing turns at once: a finger grazing the edge
 * to take the last line must not lose the page. Entering the zone draws
 * a line of ink on the band's edge (`#page-edge`) - the one still signal,
 * no animation, no countdown - and the first turn comes after a stay of
 * `EDGE_TURN_FIRST_MS`, the next ones every `EDGE_TURN_REPEAT_MS` while
 * the pointer stays (an e-ink panel needs the time to refresh, the eye to
 * find the new page); leaving the zone disarms it, and so does the lift.
 * In the zone the range's end sticks to the end of the page's last line
 * (`stretchPoint`), never to a word behind the curtain; after a turn the
 * pointer is still in the zone, so the whole new page joins the range,
 * and a finger moving back up shortens it to the word under it - "at the
 * edge I take whole pages, away from it I stop here", which is Kindle's
 * grammar. The part's last page has no zone at its foot and its first
 * none at its head: the range cannot leave the part, whose next page is
 * another document. The pages are never cut again meanwhile (`pointerHeld`).
 *
 * The zones lie beyond the text, never on its first or last line, and a
 * stay counts only for a pointer that travelled toward the edge from where
 * it landed (D294, `edgeZone` and `edgeReached` in `pages.js`): a hold on
 * the first line slid along it to take the next word turned the page back,
 * and one on the last line turned it on (Michał's report from the Boox,
 * 2026-10-05) - a phrase on either line could only be gathered a tap at a
 * time.
 *
 * @type {{ zone: import("../lib/reader/pages.js").EdgeZone, x: number, y: number, enteredAt: number, turnedAt: number | null, timer: number } | null}
 */
let edgeStay = null;

/**
 * Where the page's last full line ends, window coordinates: the curtain's
 * edge while it is drawn, the band's foot otherwise (the part's last page,
 * or a page whose last line ends on the margin).
 *
 * @param {PageTable} pages
 * @param {number} page
 * @param {{ top: number, bottom: number, floor: number }} band
 * @returns {number}
 */
function lastLineEnd(pages, page, band) {
  const cover = onPage(window.scrollY, pages.tops[page] ?? 0, band.top)
    ? curtainTop(pages.tops, page, window.scrollY, band.floor)
    : null;
  return cover === null ? band.bottom : cover;
}

/**
 * The edge zone a pointer stands in, or null (`edgeZone`, pages.js).
 *
 * @param {number} y window coordinates
 * @returns {import("../lib/reader/pages.js").EdgeZone | null}
 */
function edgeZoneAt(y) {
  const pages = pagesNow();
  if (pages === null) return null;
  const page = pageShown(pages);
  const band = pageBand();
  const view = window.visualViewport;
  const bottom = view === null ? document.documentElement.clientHeight : view.offsetTop + view.height;
  return edgeZone(y, band.top, lastLineEnd(pages, page, band), bottom, {
    up: turnTarget(pages.tops, page, "up") !== null,
    down: turnTarget(pages.tops, page, "down") !== null,
  });
}

/**
 * The pointer moved while stretching a range (the gesture's `onStretch`):
 * in a zone the stay goes on or begins, out of one it ends.
 *
 * @param {number} x
 * @param {number} y
 */
function onStretch(x, y) {
  // Said before anything else, and in both layouts: this pointer belongs to
  // a range being drawn, and its sideways travel is not a swipe (D250).
  stretching = true;
  if (!paged()) return;
  const zone = edgeZoneAt(y);
  // In a zone, and arrived there (D294): travelled toward that edge from
  // where the pointer landed. A hold that began under the last line and
  // went sideways is selecting the line; one that goes on down is asking
  // for the next page.
  const landed = pressPoint;
  if (zone === null || landed === null || !edgeReached(zone, landed.y, y)) {
    disarmEdge();
    return;
  }
  const stay = edgeStay;
  if (stay !== null && stay.zone === zone) {
    stay.x = x;
    stay.y = y;
    return;
  }
  disarmEdge();
  edgeStay = { zone, x, y, enteredAt: performance.now(), turnedAt: null, timer: 0 };
  showEdgeLine(zone);
  scheduleEdgeTurn();
}

/** The stay's next turn, on the clock `edgeTurn` keeps. */
function scheduleEdgeTurn() {
  const stay = edgeStay;
  if (stay === null) return;
  const due =
    stay.turnedAt === null ? stay.enteredAt + EDGE_TURN_FIRST_MS : stay.turnedAt + EDGE_TURN_REPEAT_MS;
  stay.timer = window.setTimeout(onEdgeDue, Math.max(0, due - performance.now()));
}

/**
 * The stay's clock rang: the turn, and the range grown onto the new page
 * in the same task (`showPageOf` reads the stretch again) - one refresh.
 * Still in the zone after the turn, unless the page turned to is the
 * part's end, where the zone is dead and the stay is over.
 */
function onEdgeDue() {
  const stay = edgeStay;
  if (stay === null) return;
  const now = performance.now();
  if (!edgeTurn(stay.zone, stay.enteredAt, stay.turnedAt, now)) {
    scheduleEdgeTurn();
    return;
  }
  // Under the finger, and never signalled (D251): a band going black in the
  // middle of a selection says less than the place it costs, and the range
  // growing onto the new page is the signal.
  turnPage(stay.zone, "drag");
  stay.turnedAt = now;
  if (edgeZoneAt(stay.y) !== stay.zone) {
    disarmEdge();
    return;
  }
  scheduleEdgeTurn();
}

/** The stay over: the clock stopped, the line gone. */
function disarmEdge() {
  const stay = edgeStay;
  if (stay === null) return;
  window.clearTimeout(stay.timer);
  edgeStay = null;
  if (pageEdge !== null) pageEdge.hidden = true;
}

/**
 * The line of ink on the edge the stay waits at: the foot's - the last
 * full line's end - or the head's, just above the first line.
 *
 * @param {import("../lib/reader/pages.js").EdgeZone} zone
 */
function showEdgeLine(zone) {
  if (pageEdge === null) return;
  const pages = pagesNow();
  if (pages === null) return;
  const band = pageBand();
  const y = zone === "down" ? lastLineEnd(pages, pageShown(pages), band) : band.top - 2;
  pageEdge.style.top = `${Math.round(y)}px`;
  pageEdge.hidden = false;
}

/**
 * Where a stretch is read while the pointer stays at an edge (the gesture's
 * `stretchPoint`): the end of the page's last full line for the foot, the
 * start of its first line for the head - the range grows to the page's
 * edge, never to a word behind the curtain. The pointer's own point
 * everywhere else - outside the zones, and in a zone the pointer only
 * landed in and has not reached (D294): the stay says, because the stay is
 * what has been through `edgeReached`, and `onStretch` has read this very
 * move before this is asked. The line's end is at the column's far side,
 * which is the left one in a right-to-left text.
 *
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
function stretchPoint(x, y) {
  const stay = edgeStay;
  if (stay === null) return { x, y };
  const pages = pagesNow();
  const column = (contentElement ?? pageMain)?.getBoundingClientRect();
  if (pages === null || column === undefined) return { x, y };
  const band = pageBand();
  const rtl = article !== null && getComputedStyle(article).direction === "rtl";
  const half = readingLine() / 2;
  if (stay.zone === "down") {
    return { x: rtl ? column.left + 3 : column.right - 3, y: lastLineEnd(pages, pageShown(pages), band) - half };
  }
  return { x: rtl ? column.right - 3 : column.left + 3, y: band.top + half };
}

/**
 * The highlighter (D106): the pen in the bar hands the selection gesture to
 * the marker - a hold and a drag draw a lasting mark, across paragraphs if
 * the hand goes there - and a tap on a mark, pen in hand, raises the one-word
 * bubble that takes it back. The gesture itself lives in `select.js`, the
 * anchors and the paint in `marks-view.js`, the rules in `lib/reader/marks.js`
 * and the rows in `lib/store/marks.js`; what lives here is the mode, the
 * bubble, and the writes with their `shown`-identity guards.
 */

/**
 * What a new mark is drawn in: the Aa panel's pick. The record has carried
 * its colour since the first mark ever written, so the choice only ever
 * says what the next stroke wears - and repainting an old mark is drawing
 * over it, which merges and takes the current ink.
 */
function currentMarkColor() {
  return settings.reader.markerColor;
}

/** The segment the marks on screen belong to - a book's part, an article's zero. */
function shownSegment() {
  return shown !== null && shown.origin === "book" ? shown.segmentIndex : 0;
}

/**
 * The pen offered only where it can write: over a document, on an engine
 * that has the highlight registry at all - without it the marks could not
 * even be shown, and a pen that writes invisibly is worse than none.
 */
function updateMarker() {
  if (markerButton === null) return;
  markerButton.hidden = shown === null || !highlightsSupported();
  markerButton.setAttribute("aria-pressed", String(markerOn));
}

/**
 * The bookmark tab offered only where the bar can fold: over a document. The
 * list always keeps its whole chrome (the stylesheet scopes the folding the
 * same way), so over it the ribbon would be a control with nothing to
 * control. The chevron's word and the ARIA state follow the stored choice.
 */
function updateChromeTab() {
  if (chromeTab === null) return;
  chromeTab.hidden = shown === null;
  const folded = settings.reader.chromeHidden;
  chromeTab.setAttribute("aria-expanded", String(!folded));
  const label = folded ? t("reader_bar_show") : t("reader_bar_hide");
  chromeTab.title = label;
  chromeTab.setAttribute("aria-label", label);
}

/**
 * Picking the pen up or putting it away. Picking it up stands the bubble and
 * the selection down (`dismiss`): the pen changes what every gesture means,
 * and an answer from the old grammar must not outlive the grammar. The
 * toolbar comes and goes with the pen (D107, Michał's wish: choose the ink
 * before the first stroke), opening in its pen state - no mark active until
 * one is tapped.
 *
 * @param {boolean} on
 */
function setMarker(on) {
  if (markerOn !== on) {
    markerOn = on;
    deselectMark();
    if (markBar !== null) markBar.hidden = !on;
    if (on) {
      // One tool in the hand at a time (Michał's word, 2026-08-17): picking
      // the pen up stops a reading and takes its bar with it, the way the
      // voice starting puts the pen away (`showSpeechBar`).
      stopReading();
      // The panels are the same rule's other half (D123): the bar lights one
      // tool, so the pen picked up closes whatever hangs under Aa or the
      // menu, and opening either puts the pen away (their click handlers).
      closePanels();
      dismiss();
    }
  }
  updateMarker();
}

function repaintMarks() {
  // A mark under a handle drag is the wet stroke's to show (D181): its own
  // dried paint would stand over a shrink.
  const marks = reshaping === null ? docMarks : withoutMark(docMarks, reshaping);
  const healed = paintMarks(marks, shown === null ? null : contentRoot(), shownSegment());
  if (healed.length > 0) adoptHealedMarks(healed);
  // The badges stand on the painted ranges, so they follow every repaint.
  showNoteBadges();
}

/**
 * Marks the paint found again by their quotes (D169), adopted into the
 * document's list under the anchors they stand at now and written back - so
 * the next open finds them without a search, the highlights page's arrow
 * lands on them, and the copy in `storage.local` carries them healed. Quiet
 * on a failed write: the paint is right regardless, and the next paint
 * heals them again.
 *
 * @param {{ from: import("../lib/reader/marks.js").Mark, to: import("../lib/reader/marks.js").Mark }[]} healed
 */
function adoptHealedMarks(healed) {
  const target = shown;
  if (target === null) return;
  docMarks = docMarks.map((one) => healed.find((pair) => pair.from === one)?.to ?? one);
  const active = healed.find((pair) => pair.from === activeMark);
  if (active !== undefined) activeMark = active.to;
  void putMarks(target.url, docMarks).catch(() => undefined);
}

/**
 * A finished stroke becoming a mark: anchored against the block order,
 * merged with whatever standing marks it touched (drawing over a mark is how
 * a mark grows), painted at once, and then written - with the paint taken
 * back and the failure said out loud if the write does not land. On a live
 * page the first mark saves the article first (D106): a mark needs a row to
 * belong to, and the same door the Save button uses is the honest way in.
 *
 * @param {Range} range
 */
async function onMarked(range) {
  const root = contentRoot();
  if (root === null) return;
  const span = anchorOf(range, root, shownSegment());
  if (span === null) return;
  await commitSpan(span, currentMarkColor());
}

/**
 * A span becoming the standing mark: merged with whatever it touched,
 * painted, made the active mark - a fresh mark opens with its pins and its
 * acts ready, because deleting or copying what was just drawn is the next
 * thing a hand does (D107, Michał's report) - and then written, with the
 * paint taken back and the failure said out loud if the write does not
 * land. The colour is the caller's word: the pen's ink for a stroke, the
 * mark's own for a growth by its neighbour - and for a handle drag, whose
 * `reshaped` mark the span replaces whatever it covers (D181): its day and
 * its note ride into the record the way its ink does, and the old outline
 * is never unioned back in, or no mark could ever get shorter.
 *
 * @param {import("../lib/reader/marks.js").MarkSpan} span
 * @param {string} color
 * @param {import("../lib/reader/marks.js").Mark} [reshaped]
 */
async function commitSpan(span, color, reshaped) {
  const target = shown;
  const root = contentRoot();
  if (target === null || root === null) return;
  deselectMark();

  const plan = reshaped === undefined ? mergePlan(docMarks, span) : reshapePlan(docMarks, reshaped, span);
  const text = quoteOfSpan(plan.span, root);
  // A growth or a merge inherits every absorbed note (`mergedNote`): drawing
  // over an annotated mark grows the mark, and the words somebody wrote on
  // it must not be the price. The reshaped mark counts as absorbed, so its
  // own note rides the same way.
  const mark =
    text === null
      ? null
      : markRecord({
          ...plan.span,
          color,
          createdAt: reshaped === undefined ? Date.now() : reshaped.createdAt,
          text,
          note: mergedNote(plan.absorbed),
          // And the moment that note was last written (D358), when one of
          // the absorbed marks had one. A mark given another shape keeps
          // the day it was drawn, so its shape is dated on its own (D360):
          // pulled back to words it once had, it is not the one deleted.
          changed: {
            ...inheritedChanges(plan.absorbed),
            ...(reshaped === undefined ? {} : { [MarkPart.RESTORED]: Date.now() }),
          },
        });
  if (mark === null) return;

  const before = docMarks;
  docMarks = placeMark(docMarks, plan.absorbed, mark);
  repaintMarks();
  const painted = paintedRangeOf(mark);
  if (painted !== null) activateMark({ mark, range: painted });

  try {
    if (target.origin === "live") {
      const kept = await keptRow(target);
      if (shown !== target) return;
      if (!kept) throw new Error("The article could not be saved");
      // A first mark that had to write the row moves the bar's toggle to
      // its kept state. Asked after every mark rather than only after a
      // write: one small read beats carrying "was it me who saved it" back.
      void refreshActions();
    }
    // The marks this one took the place of are gone by this press (D360).
    await putMarks(target.url, docMarks, Date.now());
  } catch {
    if (shown !== target) return;
    docMarks = before;
    deselectMark();
    repaintMarks();
    showNotice(t("reader_list_write_failed"));
  }
}

/**
 * The row a live article belongs to, made sure of - present already, or
 * written now through the same path the Save button uses. Two hands knock:
 * the first mark on a live page (D106), which needs a row to hang marks on,
 * and the default keep as the article opens (D124).
 *
 * Never a write over a row that is already there. `putArticle` clears the
 * marks and the reading position under the address as it writes (its rule
 * for content being replaced) - which is exactly right for the marks caller,
 * who writes the whole list right after, and would be a quiet loss for
 * anybody else. The action rows are the caller's business; both have their
 * own moment to redraw them.
 *
 * @param {NonNullable<typeof shown>} target
 * @returns {Promise<boolean>} whether the row is there to write against
 */
async function keptRow(target) {
  const existing = await getArticleMeta(target.url);
  if (shown !== target) return false;
  if (existing !== null) return true;
  return saveShownLive(target);
}

/**
 * A tap while the pen is in the hand: a mark under it turns the toolbar to
 * that mark; the word right beside the active mark grows it by that word
 * (D107, the translation gesture's own one-step grammar); bare text puts
 * the pen down whole - one tap, active mark or not. An outward ladder was
 * tried here first and Michał overruled it after living with it: a tap
 * away means "done marking", and paying two taps for it read as the page
 * not listening. Escape alone keeps the ladder - stepping outward is what
 * that key means everywhere.
 *
 * @param {number} x
 * @param {number} y
 * @param {Range} [word] the glued range of the tapped word, when there was one
 */
function onMarkTap(x, y, word) {
  // A tap on a pin's own drawing is the handle's and means nothing (D181):
  // a grab that never travelled must not put the pen down, and the pins are
  // transparent to the pointer, so the text under them would have answered.
  if (onPin(x, y, PIN_TAP_REACH)) return;
  const hit = markAt(x, y);
  if (hit !== null) {
    activateMark(hit);
    return;
  }
  if (word !== undefined && growActiveBy(word)) return;
  setMarker(false);
}

/**
 * The active mark grown by a tapped neighbour, when the tap really named
 * one: the word stands in the same paragraph as the mark's edge, with
 * nothing wordlike between them - across a paragraph break or past another
 * word, the tap keeps meaning what a tap on bare text means. The growth
 * keeps the mark's own ink: this is "this word too", never a repaint.
 *
 * @param {Range} word
 * @returns {boolean} whether the tap was answered here
 */
function growActiveBy(word) {
  const active = activeMark;
  const root = contentRoot();
  if (active === null || root === null) return false;

  const span = anchorOf(word, root, shownSegment());
  if (span === null || span.segmentIndex !== active.segmentIndex) return false;

  if (span.start.block === active.end.block && comparePoints(span.start, active.end) >= 0) {
    const prose = proseTextOf(root, active.end.block);
    if (prose === null || !wordless(prose.slice(active.end.offset, span.start.offset))) return false;
    void commitSpan({ segmentIndex: span.segmentIndex, start: active.start, end: span.end }, active.color);
    return true;
  }
  if (span.end.block === active.start.block && comparePoints(active.start, span.end) >= 0) {
    const prose = proseTextOf(root, active.start.block);
    if (prose === null || !wordless(prose.slice(span.end.offset, active.start.offset))) return false;
    void commitSpan({ segmentIndex: span.segmentIndex, start: span.start, end: active.end }, active.color);
    return true;
  }
  return false;
}

/** Escape's one step outward: the active mark down, or - with none - the pen. */
function stepOut() {
  if (activeMark !== null) deselectMark();
  else setMarker(false);
}

/**
 * The toolbar turned to one mark: the pins at its ends say which one, in
 * the mark's own true ink - a strip at the window's foot cannot point the
 * way a bubble beside the line could, and the wash tried first read as a
 * darker, wrong colour over the mark (Michał's report).
 *
 * @param {{ mark: import("../lib/reader/marks.js").Mark, range: Range }} hit
 */
function activateMark(hit) {
  activeMark = hit.mark;
  placeMarkPins(hit.range);
  refreshMarkBar();
}

/**
 * The two pins on a mark's first and last line: a stem the line's height
 * with a dot at the outer end - the shape every platform's selection
 * handles taught, and since D181 handles in fact: a press that travels
 * from one drags that end of the mark (`markHandleAt`). Page coordinates,
 * so they ride the scroll with their mark.
 *
 * @param {Range} range
 */
function placeMarkPins(range) {
  if (markPinStart === null || markPinEnd === null) return;
  // The boxes of the mark's first and last character (`markEdges`), never
  // the range's full rect list - Brave's diverges from Chrome's on a range
  // crossing blocks, and the end pin reads the same geometry the badge does.
  const { head: first, tail: last } = markEdges(range);
  if (first === null || last === null) return;

  markPinStart.style.left = `${Math.round(first.left + window.scrollX - 3)}px`;
  markPinStart.style.top = `${Math.round(first.top + window.scrollY)}px`;
  markPinStart.style.height = `${Math.round(first.height)}px`;
  markPinStart.hidden = false;

  markPinEnd.style.left = `${Math.round(last.right + window.scrollX + 1)}px`;
  markPinEnd.style.top = `${Math.round(last.top + window.scrollY)}px`;
  markPinEnd.style.height = `${Math.round(last.height)}px`;
  markPinEnd.hidden = false;
  dressMarkPins();
}

/**
 * The pins drawn only on the page shown (D239): a mark across the page's
 * edge has one end on another page, and its pin is simply not drawn - not
 * pulled to the edge, where it would say the mark ends there. The pins
 * ride the scroll in page coordinates (D181) and the curtains cover most
 * of a pin behind them, but a pin's dot stands above its stem and showed
 * in the leading over the curtain's edge. Asked again with the curtain, at
 * every turn and scroll; the scroll layout draws both pins always. Kept
 * apart from `hidden`, which says the pins are down altogether.
 */
function dressMarkPins() {
  if (markPinStart === null || markPinEnd === null || markPinStart.hidden) return;
  const pages = pagesNow();
  if (pages === null) {
    markPinStart.style.visibility = "";
    markPinEnd.style.visibility = "";
    return;
  }
  const band = pageBand();
  const foot = lastLineEnd(pages, pageShown(pages), band);
  for (const pin of [markPinStart, markPinEnd]) {
    const rect = pin.getBoundingClientRect();
    const shown = rect.top >= band.top - 1 && rect.bottom <= foot + 1;
    pin.style.visibility = shown ? "" : "hidden";
  }
}

/**
 * How far around a pin's stem a press still takes the pin for a drag: the
 * note badge's own reach (D118), a thumb's - one size on every device,
 * because the pointer media query lies on e-ink (D84). The named cost is
 * the badge's too: a drag begun on the mark's first or last word, or on
 * the strip of the lines above and below its ends, is the handle's. A tap
 * there still means the text - only a tap on the pin's own drawing
 * (`PIN_TAP_REACH`, the dot and a fingertip's slack) means nothing, so the
 * word beside the mark keeps its tap and the growth it asks for (D107).
 */
const PIN_DRAG_REACH = 20;
const PIN_TAP_REACH = 8;

/**
 * Which pin of the active mark a point lies on, if either, from `reach`
 * around its stem - null too while the pins are down: with no mark active,
 * or one the guard left unpainted, there is nothing to grab.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} reach
 * @returns {"start" | "end" | null}
 */
function pinAt(x, y, reach) {
  if (activeMark === null || markPinStart === null || markPinEnd === null || markPinStart.hidden) return null;
  return handleAt(x, y, markPinStart.getBoundingClientRect(), markPinEnd.getBoundingClientRect(), reach);
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number} reach
 * @returns {boolean}
 */
function onPin(x, y, reach) {
  return pinAt(x, y, reach) !== null;
}

/**
 * Which pin of the active mark a press lands on, if either (D181) - the
 * gesture's question before it decides what a press on the article is.
 * Answered by geometry, the way underlines and marks are hit-tested: the
 * pins stay transparent to the pointer, so a tap on one keeps meaning what
 * a tap there means.
 *
 * @param {number} x
 * @param {number} y
 * @returns {{ edge: "start" | "end", range: Range } | null}
 */
function markHandleAt(x, y) {
  const active = activeMark;
  const edge = active === null ? null : pinAt(x, y, PIN_DRAG_REACH);
  const range = active === null || edge === null ? null : paintedRangeOf(active);
  return edge === null || range === null ? null : { edge, range };
}

/**
 * A handle's drag taking (D181): the mark's dried paint comes off - the wet
 * stroke stands in for it, and a shrink could not show through it - and
 * the stroke wears the mark's own ink rather than the pen's, because what
 * it will become is this mark. The pins stay up and ride the stroke
 * (`onMarkStretch`): the first cut took them down for the drag, and Michał
 * asked from Chrome whether showing them would not be better - it is, the
 * way every platform's handles stay under the finger and say where the
 * end will land before it lifts. The toolbar stays about the mark:
 * nothing about its ink, its note or its acts changes under a drag.
 */
function onMarkResizeStart() {
  const active = activeMark;
  if (active === null) return;
  reshaping = active;
  wearDraftInk(active.color);
  repaintMarks();
}

/**
 * The stroke of a handle's drag moved to another word (D181): the pins
 * follow it, the dragged one under the finger, the other standing where
 * the mark's far end stays. The wet stroke's range has the same shape the
 * paint's has - both edge characters on the inside - so the pins measure
 * it the way they measure a painted mark.
 *
 * @param {Range} range
 */
function onMarkStretch(range) {
  if (reshaping === null) return;
  placeMarkPins(range);
}

/**
 * A handle's drag ended (D181): the mark rewritten to the stroke's range,
 * its ink, its note and its day kept - a drag says "this far", it makes no
 * new mark - and whatever other mark the new outline reaches absorbed the
 * way a stroke absorbs it. A drag that came back to where it started
 * writes nothing, and a range that cannot anchor leaves the mark as it
 * was; either way the paint and the pins return.
 *
 * @param {Range} range
 */
async function onMarkResized(range) {
  const mark = reshaping;
  reshaping = null;
  wearDraftInk(settings.reader.markerColor);
  if (mark === null) return;
  const root = contentRoot();
  const span = root === null ? null : anchorOf(range, root, shownSegment());
  const unchanged =
    span !== null &&
    span.segmentIndex === mark.segmentIndex &&
    comparePoints(span.start, mark.start) === 0 &&
    comparePoints(span.end, mark.end) === 0;
  if (span === null || unchanged || !docMarks.includes(mark)) {
    repaintMarks();
    const painted = paintedRangeOf(mark);
    if (painted !== null && activeMark === mark) placeMarkPins(painted);
    return;
  }
  await commitSpan(span, mark.color, mark);
  // A commit that did not land - the quote refused, a write rolled back -
  // leaves the mark in the list, and the list is what gets painted.
  if (docMarks.includes(mark)) repaintMarks();
}

/**
 * The ink the wet stroke wears: an alias onto the chosen colour's own
 * per-theme variable, so the draft follows the pick and the theme alike -
 * the pen's ink while drawing (D106), the mark's own under a handle drag
 * (D181), because the preview is the result.
 *
 * @param {string} color
 */
function wearDraftInk(color) {
  document.documentElement.style.setProperty("--reader-marker-current", `var(--reader-marker-${color})`);
}

/**
 * The toolbar dressed for its state (D107): with a mark active the swatches
 * wear its ink and the copy and the bin stand ready; with none they speak
 * for the pen - the same setting the Aa panel writes - and the two acts
 * step away, having nothing to act on. The two page turns (D242) follow the
 * layout instead of the mark: they are the only way to turn a page with the
 * pen in the hand, and the scrolling layout needs none - a drag that never
 * held still scrolls the article there as it always did.
 */
function refreshMarkBar() {
  if (markBar === null) return;
  const turning = paged();
  if (markTurnPrev !== null) markTurnPrev.hidden = !turning;
  if (markTurnNext !== null) markTurnNext.hidden = !turning;
  const ink = activeMark === null ? settings.reader.markerColor : activeMark.color;
  for (const button of markBar.querySelectorAll("button[data-mark-ink]")) {
    button.setAttribute("aria-pressed", String(ink === button.getAttribute("data-mark-ink")));
  }
  if (markCopyButton !== null) markCopyButton.hidden = activeMark === null;
  if (markDeleteButton !== null) markDeleteButton.hidden = activeMark === null;
  if (markNoteButton !== null) {
    markNoteButton.hidden = activeMark === null;
    if (activeMark !== null) {
      // The dot on the glyph says "annotated" at a glance; the name says
      // which act the press really is.
      const name = activeMark.note === undefined ? t("marker_note_add") : t("marker_note_edit");
      markNoteButton.title = name;
      markNoteButton.setAttribute("aria-label", name);
      markNoteButton.toggleAttribute("data-has-note", activeMark.note !== undefined);
    }
  }
}

/**
 * The active mark stood down - pins away, the toolbar back in its pen
 * state. The bar itself stays for as long as the pen does; any focus the
 * departing acts held goes back to the pen's own button rather than to the
 * body.
 */
function deselectMark() {
  activeMark = null;
  if (markPinStart !== null) markPinStart.hidden = true;
  if (markPinEnd !== null) markPinEnd.hidden = true;
  if (
    markBar !== null &&
    document.activeElement instanceof Element &&
    (document.activeElement === markCopyButton ||
      document.activeElement === markNoteButton ||
      document.activeElement === markDeleteButton)
  ) {
    markerButton?.focus();
  }
  refreshMarkBar();
}

/**
 * The bin pressed: the mark leaves the list and the paint, then the row -
 * with the same take-back as writing one, because a delete that only looked
 * deleted would be the worse failure.
 */
async function onMarkDeletePress() {
  const target = shown;
  const active = activeMark;
  deselectMark();
  if (target === null || active === null) return;

  const before = docMarks;
  docMarks = withoutMark(docMarks, active);
  if (docMarks.length === before.length) return;
  repaintMarks();

  try {
    await putMarks(target.url, docMarks, Date.now());
  } catch {
    if (shown !== target) return;
    docMarks = before;
    repaintMarks();
    showNotice(t("reader_list_write_failed"));
  }
}

/**
 * The copy pressed: the mark's own quote - the same text the exports carry,
 * block breaks as line breaks - onto the clipboard. This is the named cost
 * of D80/D86 paid back at last: the article refuses drag-to-copy, and this
 * is now the way a passage gets out without leaving the page. The feedback
 * is the button itself turning into a check for a breath: on a narrow
 * screen its word is clipped, so the glyph is the only place feedback can
 * live.
 */
async function onMarkCopyPress() {
  const active = activeMark;
  if (active === null || markCopyButton === null) return;
  try {
    await navigator.clipboard.writeText(active.text);
  } catch {
    // The clipboard refusing (no user activation, a locked-down profile) has
    // no state to show: the button simply does not claim a copy it did not
    // make.
    return;
  }
  markCopyButton.setAttribute("data-copied", "");
  if (markCopyLabel !== null) markCopyLabel.textContent = t("marker_copied");
  if (copiedTimer !== null) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copiedTimer = null;
    markCopyButton.removeAttribute("data-copied");
    if (markCopyLabel !== null) markCopyLabel.textContent = t("marker_copy");
  }, 1500);
}

/**
 * The box a noted mark's badge stands by, where a footnote's number
 * follows the mark (D350): the mark's last character, its right edge moved
 * past the number. A raised number takes the very spot the badge takes -
 * right after the last letter, above the capitals - and since D349 a mark
 * drawn to the end of an annotated sentence ends exactly before one, so the
 * two would be drawn over each other. The line is still read off the
 * letter; only where the badge begins moves. A number that is not glued to
 * the mark's end, or that the line broke before, changes nothing.
 *
 * @param {Range} range the painted mark
 * @param {import("../lib/reader/marks.js").RectLike} last the box of its last character
 * @returns {import("../lib/reader/marks.js").RectLike}
 */
function pastNoteMark(range, last) {
  const end = range.endContainer;
  if (end.nodeType !== Node.TEXT_NODE || range.endOffset < (end.textContent ?? "").length) return last;
  const next = end.nextSibling;
  if (!(next instanceof Element)) return last;
  // The number itself, or the wrapper a publisher dressed it in.
  const number = next.matches(NOTE_MARK) ? next : next.querySelector(NOTE_MARK);
  if (number === null || (next.textContent ?? "").trim() !== (number.textContent ?? "").trim()) return last;
  const boxes = number.getClientRects();
  const box = boxes[boxes.length - 1];
  if (box === undefined || box.width <= 0 || box.right <= last.right) return last;
  if (box.top >= last.bottom || box.bottom <= last.top) return last;
  return {
    top: last.top,
    bottom: last.bottom,
    left: last.left,
    right: box.right,
    width: box.right - last.left,
    height: last.height,
  };
}

/**
 * The badges of the noted marks (D118): one small button at the tail of
 * every painted mark that carries a note - the footnote's spot. The mark's
 * own text cannot take this tap (a word inside it means "translate this"),
 * so the note gets a door of its own, standing outside the article the way
 * the pins do: absolute in page coordinates, riding the scroll with the
 * text. Rebuilt whole from the painted ranges on every repaint, on resize
 * and on an Aa change - the boxes they stand on move with any reflow - and
 * cleared by the same call once nothing is painted. A document without
 * notes costs exactly nothing here.
 */
function showNoteBadges() {
  if (markNoteBadges === null) return;
  /** @type {HTMLButtonElement[]} */
  const badges = [];
  for (const mark of docMarks) {
    if (mark.note === undefined) continue;
    const range = paintedRangeOf(mark);
    if (range === null) continue;
    // The box of the mark's last character (`markEdges`), never the range's
    // full rect list - Brave's diverges from Chrome's on a range crossing
    // blocks, and the badge stood mid-mark on it.
    const last = markEdges(range).tail;
    if (last === null) continue;

    const badge = document.createElement("button");
    badge.type = "button";
    badge.className = "mark-note-badge";
    badge.title = t("marker_note_edit");
    badge.setAttribute("aria-label", t("marker_note_edit"));
    if (marksNoteIcon !== null) badge.append(marksNoteIcon.content.cloneNode(true));
    // The footnote's spot: after the mark's last box and above the
    // letters, in the gap between the lines, the drawing as large as that
    // gap allows (`noteBadgePlace`, D350) - so a mark ending in the middle
    // of a line no longer has the sheet over the next word. The drawing
    // lands on whole pixels and the press square is centred on it, growing
    // outward as it always did. Held inside the page, so a mark ending
    // against the right edge cannot push a scrollbar under the article.
    const line = range.endContainer.parentElement;
    const leading = line === null ? Number.NaN : Number.parseFloat(getComputedStyle(line).lineHeight);
    const place = noteBadgePlace(pastNoteMark(range, last), leading);
    const inset = (NOTE_BADGE_REACH - place.size) / 2;
    const left = Math.min(
      Math.round(place.left + window.scrollX) - inset,
      document.documentElement.clientWidth - NOTE_BADGE_REACH - 2,
    );
    badge.style.fontSize = `${place.size}px`;
    badge.style.left = `${left}px`;
    badge.style.top = `${Math.round(place.top + window.scrollY) - inset}px`;
    badge.addEventListener("click", () => onNoteBadgePress(mark));
    badges.push(badge);
  }
  markNoteBadges.replaceChildren(...badges);
}

/**
 * A badge pressed: the dialog over that mark. The badge and the toolbar's
 * note act are two doors to the same room, so the write goes the same way.
 *
 * @param {import("../lib/reader/marks.js").Mark} mark
 */
function onNoteBadgePress(mark) {
  const target = shown;
  if (target === null) return;
  openNoteDialog(mark, (text) => void applyNoteInDoc(target, mark, text));
}

/** The toolbar's note act (D118): the dialog over the active mark. */
function onMarkNotePress() {
  const target = shown;
  const active = activeMark;
  if (target === null || active === null) return;
  openNoteDialog(active, (text) => void applyNoteInDoc(target, active, text));
}

/**
 * What Save should do with the box's text, while the dialog stands - null
 * while it does not. Cancel, Esc, the X and the backdrop all leave it
 * unread; only Save collects it.
 *
 * @type {((text: string) => void) | null}
 */
let noteDialogSave = null;

/**
 * The note dialog over one mark (D118), whichever door led here: the mark's
 * quote up top for context, its ink on the stripe, the box holding the note
 * as it stands. What Save does with the text is the caller's `onSave` - the
 * document view edits its live list, the highlights page writes through by
 * anchor. An emptied box saved means the note removed: absence is the only
 * "no note" there is, and `markRecord` narrows emptiness into absence.
 *
 * The same dialog over a whole document (D282): the line holds the
 * document's title and wears no ink - a mark passes as it is, a document
 * passes its title and its note.
 *
 * @param {{ text: string, color?: string, note?: string }} about what the note is on
 * @param {(text: string) => void} onSave
 */
function openNoteDialog(about, onSave) {
  if (noteDialog === null || noteText === null) return;
  noteDialogSave = onSave;
  if (noteQuote !== null) {
    // textContent only - the quote came off somebody's page. Its newlines
    // collapse in the clamped line: this is context, not the passage.
    noteQuote.textContent = about.text;
    if (about.color === undefined) noteQuote.removeAttribute("data-color");
    else noteQuote.setAttribute("data-color", about.color);
  }
  noteText.value = about.note ?? "";
  noteDialog.showModal();
  // After showModal: a closed dialog is display:none, where nothing has a
  // scrollHeight to measure.
  sizeNoteBox();
}

/**
 * The box grown to the words it holds, so an existing note opens whole
 * instead of through a five-line slot (Michał's report). Collapsed first,
 * so a shrinking note shrinks the box too; the dialog's own cap and the
 * flex shrink bound the growth, and past the cap the box scrolls inside
 * itself. The two pixels are the borders the global border-box folds into
 * `height` but `scrollHeight` never counts.
 */
function sizeNoteBox() {
  if (noteText === null) return;
  noteText.style.height = "auto";
  noteText.style.height = `${noteText.scrollHeight + 2}px`;
}

/** The dialog down without saving - every way out except Save. */
function closeNoteDialog() {
  noteDialogSave = null;
  if (noteDialog !== null && noteDialog.open) noteDialog.close();
}

/** Save pressed, or its keyboard twin: the box's text to the opener's door. */
function onNoteSavePress() {
  const save = noteDialogSave;
  noteDialogSave = null;
  if (noteDialog !== null && noteDialog.open) noteDialog.close();
  if (save !== null && noteText !== null) save(noteText.value);
}

/**
 * The note landing on a mark of the document on screen: the record replaced
 * in place (a note is part of the mark the way its colour is), the toolbar
 * and the badges told, the row written - with the take-back and the notice
 * if the write does not land, the colour change's own manner. When the view
 * or the list moved while the dialog stood (a history step under the
 * modal), the edit still lands: it falls through to the anchor door, which
 * writes against whatever the row holds now.
 *
 * @param {NonNullable<typeof shown>} target
 * @param {import("../lib/reader/marks.js").Mark} mark
 * @param {string} text
 */
async function applyNoteInDoc(target, mark, text) {
  if (shown !== target || !docMarks.includes(mark)) {
    if (await writeNoteByAnchor(target.url, mark, text)) {
      showNotice(t("reader_list_write_failed"));
    }
    return;
  }

  // The press is the moment of the note's change (D358) - on the record
  // only if the note really changes, which the next line asks.
  const next = markRecord(withChange({ ...mark, note: text }, MarkPart.NOTE, Date.now()));
  if (next === null || (next.note ?? "") === (mark.note ?? "")) return;

  const before = docMarks;
  const wasActive = activeMark === mark;
  docMarks = docMarks.map((one) => (one === mark ? next : one));
  // The paint keeps its range - a note moves no endpoint - but must answer
  // for the new record: the badge about to be shown asks the paint by
  // identity, and so does the next tap on the mark.
  adoptPaintedMark(mark, next);
  if (wasActive) activeMark = next;
  refreshMarkBar();
  showNoteBadges();

  try {
    await putMarks(target.url, docMarks);
  } catch {
    if (shown !== target) return;
    docMarks = before;
    adoptPaintedMark(next, mark);
    if (activeMark === next) activeMark = mark;
    refreshMarkBar();
    showNoteBadges();
    showNotice(t("reader_list_write_failed"));
  }
}

/**
 * The note written under a document that is not (or no longer) on screen:
 * fetch the row, find the mark by its anchor - two marks cannot share one
 * (`placeMark`'s promise), so the anchor is the name that survives a
 * refetch - replace, write the list back. A mark that left the row
 * meanwhile is not a failure: the note has nothing to land on, and the
 * refreshed page will show what stands.
 *
 * @param {string} docId
 * @param {import("../lib/reader/marks.js").Mark} mark
 * @param {string} text
 * @returns {Promise<boolean>} whether the write failed and somebody should say so
 */
async function writeNoteByAnchor(docId, mark, text) {
  try {
    const list = await getMarks(docId);
    const found = list.find((one) => compareMarks(one, mark) === 0);
    if (found === undefined) return false;
    const next = markRecord(withChange({ ...found, note: text }, MarkPart.NOTE, Date.now()));
    if (next === null || (next.note ?? "") === (found.note ?? "")) return false;
    await putMarks(
      docId,
      list.map((one) => (one === found ? next : one)),
    );
    return false;
  } catch {
    return true;
  }
}

/**
 * A quote row's note act (D118): the dialog over the row's mark, the write
 * through the anchor door - the rows carry copies from a bulk read, never
 * the database's own list. The page refreshes either way: the note under
 * the quote must show what was written, and a mark that vanished meanwhile
 * should stop being offered.
 *
 * @param {import("./marks-list.js").MarkRow} row
 */
function noteMarkRow(row) {
  openNoteDialog(row.mark, (text) => {
    void (async () => {
      if (await writeNoteByAnchor(row.docId, row.mark, text)) {
        showNotice(t("reader_list_write_failed"));
      }
      if (marksShown !== null) await refreshMarks();
    })();
  });
}

/**
 * A swatch pressed, and the state says whom for (D107). With no mark active
 * the swatches ARE the pen: the press writes the same setting the Aa
 * panel's row writes, so the ink can be chosen right where the marking
 * happens - Michał's wish behind the always-standing bar. With a mark
 * active, this one mark changes its ink in place - the record is replaced
 * (its colour is part of it), painted, written, and the toolbar stays up so
 * a second thought costs one more press; the pen's own ink is not touched.
 *
 * @param {string} ink
 */
async function onMarkInkPress(ink) {
  const target = shown;
  const active = activeMark;
  if (!isMarkColor(ink)) return;

  if (active === null) {
    // The pen state: applied from what was actually stored, the panel's own
    // manner - `adoptConfig` repaints the swatches here and in Aa alike.
    adoptConfig(await writeConfig({ reader: { markerColor: ink } }));
    return;
  }
  if (target === null || active.color === ink) return;

  // A new colour is a change of the mark, dated by the press (D358).
  const next = markRecord(withChange({ ...active, color: ink }, MarkPart.COLOR, Date.now()));
  if (next === null) return;
  const before = docMarks;
  docMarks = docMarks.map((one) => (one === active ? next : one));
  activeMark = next;
  repaintMarks();
  refreshMarkBar();

  try {
    await putMarks(target.url, docMarks);
  } catch {
    if (shown !== target) return;
    docMarks = before;
    activeMark = active;
    repaintMarks();
    refreshMarkBar();
    showNotice(t("reader_list_write_failed"));
  }
}

markerButton?.addEventListener("click", () => setMarker(!markerOn));
markCopyButton?.addEventListener("click", (event) => {
  releasePress(event);
  void onMarkCopyPress();
});
markNoteButton?.addEventListener("click", () => onMarkNotePress());
markDeleteButton?.addEventListener("click", () => void onMarkDeletePress());

noteSaveButton?.addEventListener("click", () => onNoteSavePress());
noteCancelButton?.addEventListener("click", () => closeNoteDialog());
noteCloseButton?.addEventListener("click", () => closeNoteDialog());

// Esc closes a native dialog on its own; ours is only to drop the pending
// save with it, whichever way the dialog went down.
noteDialog?.addEventListener("close", () => {
  noteDialogSave = null;
});

// The paint settled after every modal dialog on this page - the note, the
// contents, the search: a modal makes the rest of the document inert, and
// WebKit up to Safari 18 anchors every highlight in inert text to nothing,
// so the marks and the underlines step out from under the dialog and did not
// always step back when it closed (`refreshHighlights` has the story). Two
// frames rather than one: the close event's task can run before the
// rendering update that takes the dialog down, and the re-anchoring has to
// land in the first frame drawn without it.
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("close", () => {
    requestAnimationFrame(() => requestAnimationFrame(() => refreshHighlights()));
  });
}

// A click that reaches the dialog element itself hit the backdrop - the
// TOC dialog's own tell (the dialog carries no padding of its own).
noteDialog?.addEventListener("click", (event) => {
  if (event.target === noteDialog) closeNoteDialog();
});

// Ctrl/Cmd+Enter saves from inside the box; Enter alone stays what it is in
// a textarea - the note's own line break.
noteText?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    onNoteSavePress();
  }
});

// The box follows the words as they are typed - growth per line, never a
// scrollbar before the dialog's cap says so.
noteText?.addEventListener("input", () => sizeNoteBox());

/**
 * A press on a button that acts and holds nothing, made with a finger or a
 * mouse: the focus stays on the button afterwards, and the bar's own rules
 * dress a focused button in a frame and a wash - which on this bar is what
 * the swatch beside it means by "chosen" (Michał's photo from the Boox,
 * 2026-09-18: the page turn read as pressed for good after every turn). The
 * button hands the focus back, so it goes straight back to its resting
 * look. A press made with the keyboard keeps it - `detail` counts a
 * pointer's clicks and is zero for Enter and Space - or the next Tab would
 * start again from the top of the page.
 *
 * Only for the acts that leave the bar standing as it was: the note opens a
 * dialog that wants the focus back when it closes, and the bin takes its own
 * button away with the mark.
 *
 * @param {MouseEvent} event
 */
function releasePress(event) {
  if (event.detail !== 0 && event.currentTarget instanceof HTMLElement) event.currentTarget.blur();
}

/**
 * Which kind of pointer is on this window, written on the root for the
 * stylesheet to read (D248). A finger or a pen leaves the button it tapped
 * standing under `:hover` until something else is tapped, and where a hover
 * is a frame and a wash - the pen's toolbar - that is a page turn reading as
 * pressed for good (Michał's photos from the Boox, 2026-09-18). Handing the
 * focus back (`releasePress` above) was only half of the answer.
 *
 * Asked of the pointer, not of a media query: the Boox answers `pointer:
 * fine` (Michał's metrics, 2026-09-14), and anything that answers `hover:
 * hover` without a mouse behind it keeps the stuck hover. `pointerover`
 * rather than `pointerdown`, so that a mouse crossing into a button says so
 * before the hover it is about to draw - a window last touched by a finger
 * dresses its hovers again as soon as a mouse moves over it. A pointer with
 * no kind to it says nothing: the attribute holds what was last known.
 */
window.addEventListener(
  "pointerover",
  (event) => {
    if (event.pointerType === "") return;
    const kind = event.pointerType === "mouse" ? "mouse" : "touch";
    const root = document.documentElement;
    if (root.dataset["pointerKind"] !== kind) root.dataset["pointerKind"] = kind;
  },
  { capture: true, passive: true },
);

// The two page turns of the pen's toolbar (D242). The pen stays in the
// hand and the active mark stays active - a press inside this bar is not a
// press away (the rule below) - so a mark whose tail moved onto the next
// page when the bar stood up is reached by turning to it, marked, reshaped
// or deleted there, as it would be anywhere else on the page.
markTurnPrev?.addEventListener("click", (event) => {
  releasePress(event);
  turnPage("up");
});
markTurnNext?.addEventListener("click", (event) => {
  releasePress(event);
  turnPage("down");
});

markBar?.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const ink = target.closest("button[data-mark-ink]")?.getAttribute("data-mark-ink");
  if (typeof ink === "string") void onMarkInkPress(ink);
});

// A press away from the toolbar, while the pen is in the hand. Presses on
// the article are not decided here - the tap they end resolves through
// `onMarkTap`, which can tell a mark from a neighbour word from bare text;
// presses on the chrome only stand the active mark down here, leaving what
// they mean to the button pressed (the two panels put the pen away whole
// when they open, D123); a press anywhere else - the margins, the action
// rows - puts the pen down whole, the bare-text tap's one-step rule.
document.addEventListener("pointerdown", (event) => {
  if (!markerOn) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (markBar?.contains(target) === true) return;
  // A badge press means its note, not "done marking" - the badge's own
  // click handler answers it.
  if (markNoteBadges?.contains(target) === true) return;
  if (article?.contains(target) === true) return;
  if (chromeBox?.contains(target) === true) {
    deselectMark();
    return;
  }
  setMarker(false);
});

// Escape keeps the outward ladder the taps gave up (Michał's call): the
// active mark stands down first, the pen second - stepping outward is what
// the key means everywhere else on this page too. With the note dialog up,
// the same press is the dialog's to answer (the keydown still bubbles here
// while the engine closes it): one Esc, one step. The rename dialog (D307)
// and the tags dialog (D331) answer the same press the same way.
document.addEventListener("keydown", (event) => {
  if (tagsDialogOpen() || tagsManageOpen()) return;
  if (event.key === "Escape" && markerOn && noteDialog?.open !== true && titleDialog?.open !== true) stepOut();
});

// A badge holds a box it measured once, and the boxes move twice over:
// the first render's layout is not the settled page's (the config lands
// async and re-wraps the article under its own text size, the action rows
// unhide once the database answers), and later the whole column travels.
// Naming every reflow source is a losing game, so the observer watches
// the effect: anything that re-wraps the text changes the body's box.
// What it cannot see is the one move that keeps the box: the body is a
// fixed-measure column centred by auto margins, so a window resize slides
// it whole without resizing it (Michał's report - the text walked out
// sideways from under a standing badge); the resize listener covers that
// travel. The paint needs nothing either way - the highlight registry
// follows its ranges by itself - and the badges are absolute, outside the
// body's own box, so replacing them cannot ring the observer back. A
// document without notes re-builds nothing on either signal.
new ResizeObserver(() => showNoteBadges()).observe(document.body);
window.addEventListener("resize", () => showNoteBadges());

/**
 * @param {boolean} [firstLoad] whether this is the load-time call - the one
 *   that may find a reloaded or session-restored tab, whose history still
 *   names the document that was on screen
 */
async function showPage(firstLoad = false) {
  const turn = ++epoch;

  // Opened with nothing to read - a restored tab after a restart, mostly.
  // That is not an error, it is the reading list's whole cue (D-c).
  const press = await readReaderPress();
  if (turn !== epoch) return;
  // Pressed in another tab, or in the popup, while the settings or the saved
  // phrases stand over the reading (D397): the room goes first, by the step
  // back that is its own way out, and this asks again where that step lands.
  // Answered over the standing room, the view changed underneath it, and its
  // entry was left in the middle of the history: Back opened the room again.
  if (!firstLoad && roomShown !== null) {
    roomLeavingTo = "press";
    // Not twice: with the step under way, from a press a moment ago, the
    // source is read where it lands, and a second step would leave the text.
    if (!roomGoing) leaveRoom();
    return;
  }
  // The press this visit stands on: the stamp the declines of the default
  // keep are filed under (D124), so a reload finds them and a new press
  // does not.
  sourceAt = press.at;
  // A load that finds only the press its entry has seen is a reload, and
  // stands where the tab stood (D400). Any other press is a new one - a tab
  // the browser had put to sleep is woken by it, and must answer. No press at
  // all is a browser started again, which brought its tabs back.
  const returning = firstLoad && (press.at === 0 || press.at === pressSeen(history.state));
  const source = returning ? null : press.source;
  if (source === null) {
    const doc = asDocState(history.state);
    const quotes = asMarksState(history.state);
    const cloud = asCloudState(history.state);
    if (doc === null && quotes === null && cloud === null) {
      // Asked for the list over a live page, which has no entry of ours to
      // step back over: the same door as below, so the same fresh start
      // (D306). On the list itself nothing is taken back - nobody left it.
      if (shown !== null) startListOver();
      await showLibrary();
    } else if (returning) {
      // A reload or a restored session, standing on an entry this page
      // pushed (D102): coming back should mean that entry's view again - a
      // document with its position riding along, or the highlights page
      // (D108), fresh the way any visit begins. If the database no longer
      // holds the document, the opener quietly refreshed the list instead;
      // make that the view, or the page would stand blank.
      if (quotes !== null) {
        await showMarks(quotes.scope, { fresh: true });
      } else if (cloud !== null) {
        showCloud(cloud.over);
      } else if (doc !== null) {
        if (doc.kind === "book") await openBook(doc.url);
        else await openSaved(doc.url);
        if (shown === null) await showLibrary();
      }
    } else {
      // Asked for the list (the popup's row, D93) while this page's own
      // entries are on top: leave through history - however many of ours
      // stand stacked (a document under the highlights under a document),
      // the walk in popstate steps through all of them, so the next Back
      // over the list keeps meaning "leave this page", not "reread that
      // article". A door named for the list, so the list starts over (D306).
      startListOver();
      unwindToList = true;
      history.back();
    }
    return;
  }

  // The Highlights row pressed on another of this extension's pages (the
  // popup, the saved phrases, the settings): the view the menu's own row
  // opens, every document's quotes, fresh the way any menu visit begins. A
  // real entry unless one is already on top, so Back keeps meaning "the view
  // this landed over" - and never stacks two copies of the same room.
  if ("marks" in source) {
    hideNotice();
    const standing = asMarksState(history.state);
    if (standing === null || standing.scope !== null) history.pushState(marksState(null), "");
    await showMarks(null, { fresh: true });
    return;
  }

  // The row of the sync, pressed in the menu of the settings or of the saved
  // phrases (D393), on the terms of the highlights' row above.
  if ("cloud" in source) {
    const standing = asCloudState(history.state);
    if (standing === null) {
      openCloud(menuButton);
    } else {
      hideNotice();
      showCloud(standing.over);
    }
    return;
  }

  const response = await webext().runtime.sendMessage({ kind: Message.READ_PAGE });
  if (turn !== epoch) return;
  const result = /** @type {import("../lib/protocol.js").Result<unknown>} */ (asResult(response));

  if (!result.ok) {
    // An article already on screen stays there. Pressing the button on a page
    // that cannot be read is a thing that happens; losing what somebody was
    // reading because of it would be a punishment for it. With nothing on
    // screen, the list is what a reader without a page shows.
    showNotice(describeError(result.code));
    // Said, and so answered: a reload finds the article, not the same words.
    if (shown === null) await showLibrary();
    else pressAnswered();
    return;
  }

  const page = asPage(result.value);
  if (page === null) {
    showNotice(describeError(ErrorCode.INTERNAL));
    if (shown === null) await showLibrary();
    else pressAnswered();
    return;
  }
  // The list's row for this address, read before the first paint: a title
  // the reader gave the page (D307) stands over it from the start, rather
  // than the page's own name for a moment first - a flicker on e-ink.
  const kept = await getArticleMeta(page.url).catch(() => null);
  if (turn !== epoch) return;
  renderLive(page, kept);
}

/**
 * @param {string} url
 * @param {MarkTarget | SearchTarget} [target] a spot to land on instead of
 *   the reading position: a mark for the highlights page's press (D108), a
 *   found phrase for a search row's (D119)
 */
async function openSaved(url, target) {
  const turn = ++epoch;
  // The position and the marks ride along in the same round trip; render is
  // synchronous, so nothing can move between the article appearing and the
  // scroll to it. Marks that cannot be read are an empty list, not a failed
  // opening - the article is the errand here.
  // The pictures too (D145): an article without any costs one range query,
  // and one that cannot read its pictures opens without them, as it would
  // have before they were saved.
  const [saved, position, marks, pictures] = await Promise.all([
    getArticle(url),
    getPosition(url),
    getMarks(url).catch(() => []),
    getPictures(url).catch(() => []),
  ]);
  if (turn !== epoch) return;
  if (saved === null) {
    // Gone under us - deleted from another reader tab. The list knows.
    await refreshLibrary();
    return;
  }
  const shownSet = shownPictureSet(pictures);
  renderSaved(saved, shownSet.resolve);
  placeOpened(url, position);
  shownPictures = shownSet.addresses;
  // A row from before the count (D226) gets it now, from the text the
  // render just counted for the header - behind the reading, never in its
  // way, and the row is what stops the next open from counting again.
  if (saved.words === undefined) void setWords(url, shownWords).catch(() => undefined);
  docMarks = marks;
  repaintMarks();
  // The action rows first, the scroll second: they stand above the article,
  // and a bar appearing after the scroll would shift the restored block by
  // its own height. Awaited before the epoch check - a row pressed during
  // the wait means this render is no longer the one on screen.
  const rendered = shown;
  await refreshActions();
  if (shown !== rendered) return;
  const landed =
    target === undefined
      ? false
      : "folded" in target
        ? scrollToSearchHit(target)
        : scrollToTargetMark(target);
  if (!landed) restorePosition(position);
  // Opening is reading's first act, and the position row's clock is what
  // orders the list - so the open itself must wind it, or a document read
  // without a single scroll would never rise. Written after the restore, the
  // save re-measures the place the restore just took: the same anchor, a
  // fresh `updatedAt`, and no move (D368) - unless the text was opened at a
  // spot asked for.
  readerMoved = landed;
  savePositionNow();
}

/**
 * The two steps around a book's text (D270, `bookFrame`): back to the
 * earlier text over the first line, on with the reading under the last -
 * each only where there is text that way. Or, with null, neither - which is
 * every view that is not a book, and a book kept in one stretch too. Whether
 * a step that the place allows is seen at all is the layout's say, in the
 * stylesheet: read by pages, a turn crosses from one stretch to the next by
 * itself and both rows are hidden, so the layout can change under a book on
 * screen with nothing here to redo.
 *
 * @param {{ index: number, count: number } | null} segment
 */
function showSegmentNav(segment) {
  const frame = segment === null ? null : bookFrame(segment);
  if (segmentNavTop !== null) segmentNavTop.hidden = frame === null || !frame.earlier;
  if (segmentNavEnd !== null) segmentNavEnd.hidden = frame === null || !frame.onward;
}

/**
 * The quiet line over a book whose language is not what the current pair
 * translates from (O20): with the settings one press away, and never acted
 * on by itself. Books that do not declare a language, and books that match,
 * say nothing. Said at the book's beginning alone (D270, the caller's
 * rule): it is about the book, and over every stretch of it - sixty-three
 * times in a long novel - it was a standing banner about a setting, in the
 * middle of the reading. A word selected in such a book still says what is
 * the matter where it matters: the bubble names the language it found.
 *
 * @param {import("../lib/store/book.js").BookMeta | null} book
 */
function showBookNote(book) {
  notedBook = book;
  if (bookNote === null || bookNoteText === null) return;
  const declared = book === null ? "" : primaryLanguage(book.lang ?? "");
  // With translation off (D120) - or no pair chosen at all - there is no
  // pair to mismatch: the note would warn about a translation nobody is
  // getting.
  const source = settings.translationOff ? null : settings.sourceLang;
  const mismatch =
    source !== null && declared.length > 0 && declared !== primaryLanguage(source);
  // While the word about the pair stands under the bar (D324) the line
  // would say the same thing a second time, two rows lower.
  bookNote.hidden = !mismatch || noticeOffer === "pair";
  if (mismatch && source !== null && book !== null) {
    bookNoteText.textContent = t("reader_book_pair_note", [
      languageName(declared),
      languageName(primaryLanguage(source)),
    ]);
  }
  offerBookPair(mismatch ? declared : "");
}

/**
 * The book the line above was last asked about, or null: what the line is
 * said again for when the pair changes under it (`adoptConfig`) - a pair
 * switched from the line itself, from the Aa panel or in another tab makes
 * the line untrue on the spot.
 *
 * @type {import("../lib/store/book.js").BookMeta | null}
 */
let notedBook = null;

/**
 * The pairs this device can work with (D324): the popup's own list, read
 * the way the popup reads it - the models stored here, and with translation
 * switched off the dictionaries' pairs beside them (D165). A store that
 * will not open offers nothing.
 *
 * @param {import("../lib/config.js").Config} config
 * @returns {Promise<import("../popup/choices.js").PairChoice[]>}
 */
async function pairsOffered(config) {
  const installed = await listModels().catch(() => []);
  /** @type {import("../popup/choices.js").PairChoice[]} */
  let dictionaries = [];
  if (config.translationOff) {
    try {
      dictionaries = (await listDictionaries())
        .filter((dictionary) => dictionary.ready)
        .map(({ langFrom, langTo }) => ({ pair: `${langFrom}${langTo}`, from: langFrom, to: langTo }));
    } catch {
      dictionaries = [];
    }
  }
  return pairChoices(config, installed, dictionaries);
}

/**
 * What the last read of the stores offered, kept for the two places that
 * show it: the Aa panel's row and the line over a book.
 *
 * @type {import("../popup/choices.js").PairChoice[]}
 */
let pairsKnown = [];

/** Counts the reads, so that a slow one does not paint over a later one. */
let pairsAsked = 0;

/**
 * The pair row of the Aa panel and the offer in the book's line (D324),
 * drawn from the stores as they are now. Asked when the settings land and
 * when the panel opens: a model downloaded on the settings page since is a
 * pair to choose here.
 */
async function renderPairChoice() {
  const asked = ++pairsAsked;
  const config = settings;
  const choices = await pairsOffered(config);
  if (asked !== pairsAsked) return;
  pairsKnown = choices;

  if (pairSetting !== null && pairChoice !== null) {
    pairChoice.replaceChildren(
      ...choices.map((choice) => {
        const option = document.createElement("option");
        option.value = choice.pair;
        option.textContent = pairLabel(choice.from, choice.to);
        option.selected = choice.from === config.sourceLang && choice.to === config.targetLang;
        return option;
      }),
    );
    const stood = !pairSetting.hidden;
    pairSetting.hidden = !pairRowStands(chosenPair(config), choices);
    // A row that came or went under an open panel changes what the panel
    // has below its fold.
    if (stood === pairSetting.hidden) dressPanelMore();
  }
  offerPairWord();
  showBookNote(notedBook);
}

/**
 * What the reader answered when a document asked about the pair (D327), by
 * the name `shown` knows the document by: the pair they switched to over
 * it, or the pair they said no to. A saved article's and a book's answer
 * is read off its row as the text stands up and written back to it
 * (`answerPair`); a page read without being kept has no row, and its answer
 * lives here as long as this page does - what D324 gave every text.
 *
 * @type {Map<string, import("../lib/store/pair-answer.js").PairAnswer>}
 */
const pairAnswers = new Map();

/**
 * The text the word about the pair is asked over: the one that last stood
 * up (`renderArticle`), by the name the map above keeps.
 */
let pairWordText = "";

/** Where that text came from: a book's answer is written to the book's row. */
let pairWordOrigin = /** @type {"live" | "saved" | "book"} */ ("live");

/**
 * Whether the row of that text has been asked for its answer. A saved
 * article and a book bring theirs as they stand up; a live page may have a
 * row from an earlier reading (D124 keeps what is read), and the word waits
 * for it - an offer the reader closed last week must not show for the
 * moment the read takes.
 */
let pairRowRead = false;

/**
 * The text whose own pair has had its turn (D327): taken as the text stood
 * up, or found chosen already. Once a text - a pair changed by hand
 * afterwards, here or in another tab, is the reader's later word and is not
 * switched back under them. Cleared when another text stands up; a book's
 * next stretch is the same text.
 */
let pairSettled = "";

/**
 * The pair the reader took by itself for the text on screen, while the
 * notice saying so stands - what the way back writes down as not wanted.
 *
 * @type {{ from: string, to: string } | null}
 */
let pairTaken = null;

/**
 * A text stands up, as far as the word about the pair is concerned.
 *
 * @param {string} text the document's name
 * @param {"live" | "saved" | "book"} origin
 * @param {import("../lib/store/pair-answer.js").PairAnswer | null} answer what its row holds, null for none and for a live page
 */
function standPairWord(text, origin, answer) {
  if (pairWordText !== text) pairSettled = "";
  pairWordText = text;
  pairWordOrigin = origin;
  // A row without an answer does not unsay one given on this page: the
  // write may still be on its way, and a write that failed leaves the
  // answer good for as long as the page lives.
  if (answer !== null) pairAnswers.set(text, answer);
  pairRowRead = origin !== "live";
  if (!pairRowRead) void readLivePair(text);
}

/**
 * The answer a live page's row holds, if the page was kept by an earlier
 * reading, and the word about the pair asked again now that it is known.
 * A store that will not open has no answer to give.
 *
 * @param {string} text the page's address
 */
async function readLivePair(text) {
  const row = await getArticleMeta(text).catch(() => null);
  if (pairWordText !== text) return;
  if (row !== null && row.pair !== undefined) pairAnswers.set(text, row.pair);
  pairRowRead = true;
  offerPairWord();
}

/**
 * An answer about the pair, kept: for this page's life in the map, and on
 * the document's row where it has one - `setArticlePair` writes nothing for
 * an address nobody kept. Quiet when the write fails: the answer still
 * holds on this page, and the next opening asks again at worst.
 *
 * @param {import("../lib/store/pair-answer.js").PairAnswer} answer
 */
function answerPair(answer) {
  const text = pairWordText;
  if (text === "") return;
  pairAnswers.set(text, answer);
  const written = pairWordOrigin === "book" ? setBookPair(text, answer) : setArticlePair(text, answer);
  void written.catch(() => undefined);
}

/**
 * What the browser's detector made of the texts that declare no language
 * (D324), by the same name: asked once per text while this page lives, ""
 * while the answer is on its way and for no verdict. Nothing is stored.
 *
 * @type {Map<string, string>}
 */
const pairWordHeard = new Map();

/**
 * The language of the text on screen, for the word about the pair: what the
 * text declares, and for a text that declares nothing what the detector
 * heard - asked here, the first time the answer could become an offer
 * (`worthHearing`). A text whose offer was closed is not handed over again
 * (D327): the pair that was offered then translates from its language, and
 * that is the language asked about now.
 *
 * @returns {string} a primary subtag, or "" for not known (yet)
 */
function pairWordLanguage() {
  const declared = primaryLanguage(article?.getAttribute("lang") ?? "");
  if (declared !== "") return declared;
  const said = declinedLanguage(pairAnswers.get(pairWordText) ?? null);
  if (said !== "") return said;
  const heard = pairWordHeard.get(pairWordText);
  if (heard !== undefined) return heard;
  if (worthHearing(chosenPair(settings), declared, pairsKnown)) void hearText(pairWordText);
  return "";
}

/**
 * The detector asked about a text that declares no language (D324): handed
 * one paragraph of it (`sampleOf`; `detectLanguage` cuts it to 400
 * characters), on this device, by the browser's own component - PRIVACY.md,
 * "Language detection". The word about the pair is asked again when the
 * answer names a language and the same text still stands.
 *
 * @param {string} text the text's name, as `pairWordText` holds it
 */
async function hearText(text) {
  const heard = await hearLanguage(text);
  if (heard !== "" && pairWordText === text) offerPairWord();
}

/**
 * The asking itself, and the answer kept under the text's name. One more
 * caller since D326: the offer to fetch a pair, over a text that declares
 * no language on a device with no pair chosen - the same one paragraph,
 * handed over when a bubble found no model, and only then.
 *
 * @param {string} text the text's name, as `pairWordText` holds it
 * @returns {Promise<string>} a primary subtag, or "" for no verdict
 */
async function hearLanguage(text) {
  if (article === null) return "";
  pairWordHeard.set(text, "");
  const paragraphs = Array.from(article.querySelectorAll("p"), (paragraph) => paragraph.textContent ?? "");
  // A text without a single paragraph element is read from its beginning.
  const sample = sampleOf(paragraphs.length > 0 ? paragraphs : [article.textContent ?? ""]);
  const heard = textLanguage(await detectLanguage(sample));
  if (heard !== "") pairWordHeard.set(text, heard);
  return heard;
}

/**
 * The word about the pair (D324): over a text whose declared language the
 * chosen pair does not translate from, on a device that has a pair which
 * does, the notice under the bar says both and offers that pair by name -
 * one press, the write the Aa panel's row makes. Under the bar and not at
 * the text's beginning, because a text is seldom opened at its beginning: a
 * book or an article come back to stands where the reading stopped (Michał,
 * 2026-12-11), and a line over the first page is read once. An article is
 * offered it as a book is; what it declares is what its page declared, and
 * a text that declares nothing is asked about by the browser's detector
 * (`pairWordLanguage`).
 *
 * Never acted on by itself, and never over a sentence about something that
 * went wrong or the word about pages, which is owed an answer first. The
 * word about pictures gives way: that one is said again over the next text
 * with pictures, and where the saved phrases go is the more pressing of the
 * two. Asked as a text stands up, as the settings land and as the stores
 * are read - the pairs are known only after the last of these.
 *
 * The answer stays with the document (D327). A pair the reader switched to
 * over it is the document's own: opened under another pair, the reader
 * takes it without asking again (`takeOwnPair`) and nothing is offered. An
 * offer that was closed is not made over that document again, for as long
 * as it would be the same pair (`declined`); the book's own line and the Aa
 * panel's row are what remains.
 */
function offerPairWord() {
  if (notice === null || noticeText === null || noticeAct === null) return;
  const pair = chosenPair(settings);
  // The sentence about a pair taken for this text is true only while that
  // pair is the chosen one.
  if (noticeOffer === "pair-back" && !samePair(pair, pairTaken)) hideNotice();
  const asked = settingsAdopted && pair !== null && article !== null && !article.hidden && pairRowRead;
  const answer = asked ? (pairAnswers.get(pairWordText) ?? null) : null;
  const own = ownPair(answer, pairsKnown);
  if (own !== null && pair !== null) {
    if (noticeOffer === "pair") hideNotice();
    takeOwnPair(own, pair);
    return;
  }
  const standing = noticeOffer === "pair";
  if (!notice.hidden && !standing && noticeOffer !== "pictures") return;
  const language = asked ? pairWordLanguage() : "";
  const offered = asked ? pairForLanguage(pair, language, pairsKnown) : null;
  if (offered === null || pair === null || declined(answer, offered)) {
    if (standing) hideNotice();
    return;
  }
  noticeText.textContent = t("reader_pair_notice", [languageName(language), pairLabel(pair.from, pair.to)]);
  offerMarkRemoval(null);
  noticeOffer = "pair";
  readingBefore = null;
  dressPairAct(offered.pair, t("reader_pair_switch", pairLabel(offered.from, offered.to)));
  wordSaid = true;
  notice.hidden = false;
  if (!standing) showBookNote(notedBook);
}

/**
 * @param {{ from: string, to: string } | null} one
 * @param {{ from: string, to: string } | null} other
 * @returns {boolean}
 */
function samePair(one, other) {
  return one !== null && other !== null && one.from === other.from && one.to === other.to;
}

/**
 * The notice's button as a pair's name - the pair to switch to (D324), or
 * the pair to go back to (D327) - pressed once and never armed.
 *
 * @param {string} pair the choice's key, which the press reads back
 * @param {string} label
 */
function dressPairAct(pair, label) {
  if (noticeAct === null) return;
  noticeAct.removeAttribute("data-label");
  noticeAct.removeAttribute("data-title");
  noticeAct.style.removeProperty("min-width");
  noticeAct.dataset["pair"] = pair;
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
  noticeAct.hidden = false;
}

/**
 * The document's own pair, taken as the document is opened under another
 * one (D327): the write the reader's own press made the last time, made
 * for them, and said under the bar with the way back beside it. Once a
 * text (`pairSettled`), and only then - never again under a reader who has
 * since chosen another pair by hand.
 *
 * @param {import("../popup/choices.js").PairChoice} own
 * @param {{ from: string, to: string }} pair the chosen pair
 */
function takeOwnPair(own, pair) {
  const text = pairWordText;
  if (pairSettled === text) return;
  pairSettled = text;
  if (samePair(own, pair)) return;
  void writeConfig({ sourceLang: own.from, targetLang: own.to })
    .then((config) => {
      adoptConfig(config);
      if (pairWordText === text) sayPairTaken(own, pair);
    })
    .catch(() => undefined);
}

/**
 * The sentence about a pair the reader took by itself (D327), with the pair
 * it took the place of one press away - never over a sentence about
 * something that went wrong or a word that is owed an answer; the word
 * about pictures gives way, as it does to the offer.
 *
 * @param {import("../popup/choices.js").PairChoice} own the pair taken
 * @param {{ from: string, to: string }} before the pair it replaced
 */
function sayPairTaken(own, before) {
  if (notice === null || noticeText === null || noticeAct === null) return;
  if (!notice.hidden && noticeOffer !== "pictures") return;
  noticeText.textContent = t("reader_pair_taken", pairLabel(own.from, own.to));
  offerMarkRemoval(null);
  noticeOffer = "pair-back";
  pairTaken = { from: own.from, to: own.to };
  readingBefore = null;
  // The way back is offered while this device still has the pair to go
  // back to; without it the sentence stands alone.
  const back = pairsKnown.find((choice) => samePair(choice, before));
  if (back !== undefined) dressPairAct(back.pair, t("reader_pair_back", pairLabel(back.from, back.to)));
  wordSaid = true;
  notice.hidden = false;
}

/**
 * The press on an offer of a pair - the notice's button or the link in the
 * book's line: the pair is written, and it becomes the document's own
 * (D327), which the next opening takes without asking.
 *
 * @param {string} pair a choice's key
 */
function takePair(pair) {
  const choice = pairsKnown.find((one) => one.pair === pair);
  if (choice !== undefined) {
    pairSettled = pairWordText;
    answerPair({ from: choice.from, to: choice.to, taken: true });
  }
  choosePair(pair);
}

/**
 * The offer closed (D327): the pair it named is not offered over this
 * document again. Read off the button before the notice goes.
 */
function declinePair() {
  const offered = pairsKnown.find((one) => one.pair === (noticeAct?.dataset["pair"] ?? ""));
  if (offered !== undefined) answerPair({ from: offered.from, to: offered.to, taken: false });
}

/**
 * The way back from a pair the reader took by itself (D327): the pair that
 * stood before is written again, and the document's own pair becomes one
 * the reader said no to - a document that switched back on every opening
 * would have to be undone on every opening.
 *
 * @param {string} pair the key of the pair to go back to
 */
function leaveOwnPair(pair) {
  if (pairTaken !== null) answerPair({ from: pairTaken.from, to: pairTaken.to, taken: false });
  pairTaken = null;
  choosePair(pair);
}

/**
 * A pair chosen in the Aa panel's row over a document that has a pair of
 * its own (D327): another pair from the same language is the document's
 * new own pair - the reader changed what this text is translated into. A
 * pair from another language is a change of the setting and nothing about
 * this document, which keeps its own.
 *
 * @param {string} pair a choice's key
 */
function keepOwnPair(pair) {
  if (article === null || article.hidden) return;
  const answer = pairAnswers.get(pairWordText) ?? null;
  const choice = pairsKnown.find((one) => one.pair === pair);
  if (answer === null || !answer.taken || choice === undefined) return;
  if (primaryLanguage(choice.from) !== primaryLanguage(answer.from)) return;
  answerPair({ from: choice.from, to: choice.to, taken: true });
}

/**
 * The pair the book's language calls for, offered in the book's line by
 * name - or the link hidden, where the line is not said or no pair of this
 * device translates from that language (`pairForLanguage`).
 *
 * @param {string} declared the book's language while the line is said, `""` otherwise
 */
function offerBookPair(declared) {
  if (bookNoteSwitch === null) return;
  const offered = pairForLanguage(chosenPair(settings), declared, pairsKnown);
  bookNoteSwitch.hidden = offered === null;
  if (offered === null) {
    delete bookNoteSwitch.dataset["pair"];
    return;
  }
  bookNoteSwitch.dataset["pair"] = offered.pair;
  bookNoteSwitch.textContent = t("reader_pair_switch", pairLabel(offered.from, offered.to));
}

/**
 * The one write both doors make (D324), and the popup's own: the two halves
 * of the pair together. Every open page notices through `storage.onChanged`
 * and asks for the vocabulary of the new pair; this page adopts what was
 * stored, which redraws the row and takes the book's line away.
 *
 * @param {string} pair a choice's key, as the row and the line carry it
 */
function choosePair(pair) {
  const choice = pairsKnown.find((one) => one.pair === pair);
  if (choice === undefined) return;
  void writeConfig({ sourceLang: choice.from, targetLang: choice.to }).then(adoptConfig);
}

/**
 * A fetch of a pair under way (D326), or null: what was offered, the way to
 * stop it, and the promise the bubble waits on - whether a model answers,
 * settled when the whole fetch has ended, the dictionary's part included:
 * the bubble's first answer then has the dictionary's lines in it. `line`
 * is what the fetch last said, wherever it was shown; `watcher` is the
 * bubble that waits and shows the lines itself (it answers false once it is
 * gone). `modelIn` says the model is stored; `told` says the waiting bubble
 * was given the sentence the model's road ended on; `owed` says the fetch
 * ended on something the reader must be told under the bar whatever the
 * bubble showed - the model is there and the dictionary is not. `quiet`
 * says the reader closed the progress themselves, so nothing is said under
 * the bar again until there is an outcome.
 *
 * @type {{ offer: import("../lib/reader/pair-install.js").PairToInstall, controller: AbortController, ready: Promise<boolean>, quiet: boolean, line: string, watcher: ((line: string) => boolean) | null, modelIn: boolean, told: boolean, owed: boolean } | null}
 */
let installing = null;

/**
 * The sentence a fetch ended on, kept while it could not be said: the notice
 * stands in the text's own flow, so showing it moves every line under it -
 * under an open bubble, which would be left beside the wrong line, or under
 * a finger on its way to a word. It is said in the first calm moment
 * (`installCalm`).
 *
 * @type {string | null}
 */
let installSaid = null;

/**
 * How long after the last lift of a pointer the page counts as calm: the
 * gap between the two presses of a double click, with room to spare. A
 * notice arriving inside it moves the text between the presses and the
 * second one selects another word.
 */
const INSTALL_CALM_MS = 600;

/**
 * Whether the notice is kept at the height the progress had: the sentence a
 * fetch ends on takes the progress's place, and it is shorter than the
 * progress with its button - the difference would move the text all the
 * same. Let go in the first calm moment.
 */
let installHolds = false;
let pointerLiftedAt = Number.NEGATIVE_INFINITY;
let installCalmTimer = 0;

/** Whether a fetch may speak under the bar right now: not under a room, which covers the bar. */
function installMaySpeak() {
  return roomShown === null && !bubbleOpen() && !pointerHeld && performance.now() - pointerLiftedAt >= INSTALL_CALM_MS;
}

/**
 * A bubble closed or a pointer lifted while a fetch has something to say,
 * or while the word about ordinary pages is owed (D329):
 * it is said once the page has been left alone for a moment. Armed again by
 * every lift, so a hand still at work keeps it waiting.
 */
function awaitInstallCalm() {
  if (installing === null && installSaid === null && !installHolds && !pagesOwed) return;
  window.clearTimeout(installCalmTimer);
  installCalmTimer = window.setTimeout(installCalm, INSTALL_CALM_MS);
}

function installCalm() {
  if (!installMaySpeak()) return;
  if (installHolds) {
    installHolds = false;
    notice?.style.removeProperty("min-height");
    notice?.style.removeProperty("box-sizing");
  }
  if (installing !== null) {
    showInstalling(installing);
    return;
  }
  if (installSaid !== null) {
    const text = installSaid;
    installSaid = null;
    showNotice(text);
    return;
  }
  // The word about ordinary pages waits for the same calm (D329), behind
  // whatever the fetch itself had to say.
  offerPagesWord();
}

/**
 * The pair the bubble last named, kept for the press that follows: Download
 * fetches what the sentence over it said, whatever the lists say by then.
 *
 * @type {import("../lib/reader/pair-install.js").PairToInstall | null}
 */
let installOffered = null;

/**
 * The language of the text on screen, asked for the sake of an offer to
 * fetch (D326): what the text declares, else what the browser's detector
 * hears in one paragraph of it (`hearLanguage`) - asked now if nobody has
 * yet. Not known over anything that is not one document: the quote rows of
 * the highlights page show many at once.
 *
 * @returns {Promise<string>} a primary subtag, or ""
 */
async function textLanguageNow() {
  if (shown === null || article === null || article.hidden) return "";
  const declared = primaryLanguage(article.getAttribute("lang") ?? "");
  if (declared !== "") return declared;
  // Asked once per text, whoever asks (PRIVACY.md): an answer on its way or
  // an answer of "no verdict" is not asked for again.
  const heard = pairWordHeard.get(pairWordText);
  return heard !== undefined ? heard : await hearLanguage(pairWordText);
}

/**
 * What a bubble that found no model can offer to fetch (D326,
 * `pairToInstall` holds the rule): read when a bubble asks and never
 * before - the lists as the settings page last fetched them, else the
 * package's own, and the dictionaries on the device. Nothing here touches
 * the network.
 *
 * @returns {Promise<import("../lib/reader/pair-install.js").PairToInstall | null>}
 */
async function pairToFetch() {
  const [liveModels, liveDictionaries, shelved, language] = await Promise.all([
    readLiveModels(),
    readLiveDictionaries(),
    listDictionaries().catch(() => []),
    textLanguageNow(),
  ]);
  return pairToInstall({
    pair: chosenPair(settings),
    language,
    wanted: navigator.languages,
    models: liveModels?.models ?? registryModels(),
    dictionaries: liveDictionaries?.dictionaries ?? catalogDictionaries(),
    // A dictionary half-written by an interrupted import counts as here: the
    // settings page offers to continue it, and a second copy would not.
    shelved,
  });
}

/**
 * The bubble's question (`reading.js`, `pairOffer`): the sentence naming
 * the pair and what its model weighs - the dictionary's size is not in the
 * catalogue, so only its coming is said - or, while a fetch is under way,
 * the line it last said and the promise of its model.
 *
 * @returns {Promise<{ text: string, running: Promise<boolean> | null } | null>}
 */
async function pairOffer() {
  if (installing !== null) return { text: installing.line, running: installing.ready };
  const offer = await pairToFetch();
  installOffered = offer;
  if (offer === null) return null;
  const { model } = offer;
  const size = megabytes(model.downloadBytes > 0 ? model.downloadBytes : model.bytes);
  const pair = pairLabel(offer.from, offer.to);
  return {
    text: offer.dictionary === null ? t("bubble_install_model", [pair, size]) : t("bubble_install_pair", [pair, size]),
    running: null,
  };
}

/**
 * The press on the bubble's Download (D326): the one explicit press every
 * download of this extension starts with, made where the text is read.
 * `watcher` is the pressed bubble, which shows the progress itself for as
 * long as it stands - nothing moves under it that way.
 *
 * @param {((line: string) => boolean) | null} [watcher]
 * @returns {Promise<boolean>} whether a model answers once the fetch has ended
 */
function installPair(watcher = null) {
  if (installing !== null) {
    watchPair(watcher);
    return installing.ready;
  }
  const offer = installOffered;
  if (offer === null) return Promise.resolve(false);
  const controller = new AbortController();
  /** @type {(ready: boolean) => void} */
  let modelSettled = () => {};
  /** @type {Promise<boolean>} */
  const ready = new Promise((resolve) => {
    modelSettled = resolve;
  });
  const run = { offer, controller, ready, quiet: false, line: "", watcher, modelIn: false, told: false, owed: false };
  installing = run;
  installSaid = null;
  void fetchPair(run)
    .catch((error) => {
      run.owed = true;
      return String(error instanceof Error ? error.message : error);
    })
    .then((outcome) => {
      // A bubble that showed the whole fetch and now gets its answer has
      // seen the outcome: the translation is it. Asked before the bubble is
      // released, with the line it already shows.
      const shown = run.modelIn && !run.owed && run.watcher !== null && run.watcher(run.line);
      // Whatever happened, the bubble is not left waiting and the fetch
      // ends on an outcome - also over a reader who closed the progress.
      modelSettled(run.modelIn);
      installing = null;
      endInstalling(outcome, run.told || shown);
    });
  return ready;
}

/**
 * A bubble opened while a fetch runs (`reading.js`): it waits for the same
 * model, and shows the lines from here on.
 *
 * @param {((line: string) => boolean) | null} watcher
 */
function watchPair(watcher) {
  if (installing !== null && watcher !== null) installing.watcher = watcher;
}

/** Cancel pressed in the bubble that shows a fetch - the notice's own Cancel, from there. */
function cancelPair() {
  installing?.controller.abort();
}

/**
 * The sentence a fetch ended on. Where the progress stands under the bar it
 * takes that place, and under a bubble or a hand at work the box keeps the
 * progress's height (`installHolds`) - nothing moves. A failure the waiting bubble was given
 * is said there, beside the offer to try again, and not a second time.
 * So is a fetch that went well under a bubble that showed all of it: the
 * translation in that bubble is the outcome. Otherwise it waits for a calm
 * moment, as the progress does.
 *
 * @param {string} text
 * @param {boolean} told
 */
function endInstalling(text, told) {
  if (noticeOffer === "install" && notice !== null && !notice.hidden) {
    const height = installMaySpeak() ? null : notice.getBoundingClientRect().height;
    showNotice(text);
    if (height !== null) {
      notice.style.boxSizing = "border-box";
      notice.style.minHeight = `${height}px`;
      installHolds = true;
      awaitInstallCalm();
    }
    return;
  }
  if (told) return;
  if (installMaySpeak()) {
    showNotice(text);
    return;
  }
  installSaid = text;
  awaitInstallCalm();
}

/**
 * What a fetch has to say now. The bubble that waits for the pair shows it
 * itself, where the reader is looking; under the bar it is said when no
 * bubble shows it (`showInstalling`).
 *
 * @param {NonNullable<typeof installing>} run
 * @param {string} text
 */
function sayInstalling(run, text) {
  run.line = text;
  if (run.watcher !== null && !run.watcher(text)) run.watcher = null;
  showInstalling(run);
}

/**
 * The progress of a fetch in the notice under the bar: a download outlives
 * the bubble it was pressed in, and the notice is the one line of this page
 * that stays while the reader goes on reading. Cancel stands under it. Not
 * said over another sentence - that one is about something that went wrong -
 * nor after the reader closed it; a notice put away by a turn to another
 * text comes back with the next step. And never brought in under an open
 * bubble or a hand at work (`installMaySpeak`): the notice moves the text.
 *
 * @param {NonNullable<typeof installing>} run
 */
function showInstalling(run) {
  const text = run.line;
  if (notice === null || noticeText === null || noticeAct === null || run.quiet) return;
  if (noticeOffer === "install" && !notice.hidden) {
    if (noticeText.textContent !== text) noticeText.textContent = text;
    return;
  }
  if (!installMaySpeak()) return;
  if (!notice.hidden && noticeOffer !== "pair" && noticeOffer !== "pictures") return;
  const pairWord = noticeOffer === "pair";
  noticeText.textContent = text;
  offerMarkRemoval(null);
  noticeOffer = "install";
  readingBefore = null;
  const label = t("action_cancel");
  noticeAct.removeAttribute("data-label");
  noticeAct.removeAttribute("data-title");
  noticeAct.style.removeProperty("min-width");
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
  noticeAct.hidden = false;
  notice.hidden = false;
  if (pairWord) showBookNote(notedBook);
}

/**
 * The fetch itself: the model by the one road a model takes onto a device
 * (`installModel` - downloaded, checked, tried in the engine, stored), the
 * pair it brings where none was chosen, and then the dictionary by the road
 * the settings page takes (`lib/dict/install.js`). The bubble that waits is
 * answered when both are in (Michał, 2026-12-11): a word's first answer
 * then comes with the dictionary's lines, which is what the pair was
 * fetched for. A dictionary that fails or is cancelled never unsays the
 * model - the bubble is answered all the same.
 *
 * @param {NonNullable<typeof installing>} run
 * @returns {Promise<string>} the sentence the fetch ends on
 */
async function fetchPair(run) {
  const { offer, controller } = run;
  const pair = pairLabel(offer.from, offer.to);
  const size = offer.model.downloadBytes > 0 ? offer.model.downloadBytes : offer.model.bytes;
  const downloading = t("options_downloading_model", [pair, megabytes(size)]);
  // A list that names no download size has no total to count towards: the
  // bytes received are said alone, as on the settings page.
  const sized = offer.model.downloadBytes > 0;
  sayInstalling(run, downloading);

  const model = await installModel(offer.model, {
    signal: controller.signal,
    onProgress: ({ received, total }) =>
      sayInstalling(
        run,
        `${downloading} ${sized ? t("options_progress_of", [megabytes(received), megabytes(total)]) : megabytes(received)}`,
      ),
    onChecking: () => sayInstalling(run, t("options_checking_model", pair)),
  });
  if (!model.ok) {
    // The bubble that waited is given the reason before it hears "no model".
    run.told = run.watcher !== null && run.watcher(model.text);
    return model.text;
  }

  // The first model brings its pair, as on the settings page; a pair already
  // chosen is the pair that was offered, and stays as it is.
  if (chosenPair(settings) === null) {
    adoptConfig(await writeConfig({ sourceLang: offer.from, targetLang: offer.to }));
  }
  void renderPairChoice();
  run.modelIn = true;
  if (offer.dictionary === null) return t("reader_install_ready", pair);

  /** What the dictionary's road last said, for the outcome when it ends without one. */
  let last = "";
  let cancelled = false;
  /**
   * @param {string} text
   * @param {"idle" | "busy" | "error"} [tone]
   */
  const say = (text, tone = "idle") => {
    last = text;
    if (tone === "busy") sayInstalling(run, text);
  };
  const fetching = t("options_downloading_dictionary", pair);
  say(fetching, "busy");

  /** @type {import("../lib/dict/store.js").Dictionary | null} */
  let stored = null;
  try {
    const fetched = await fetchDictionaryFiles(offer.dictionary.url, controller.signal, ({ received }) =>
      sayInstalling(run, `${fetching} ${megabytes(received)}`),
    );
    if (!fetched.ok) {
      cancelled = fetched.tone === "idle";
      say(fetched.text, fetched.tone);
    } else if (controller.signal.aborted) {
      cancelled = true;
    } else {
      const entry = offer.dictionary;
      const ran = await withImportLock(async () => {
        stored = await storeDictionary(fetched.value.files, {
          base: fetched.value.base,
          langFrom: offer.from,
          langTo: offer.to,
          say,
          signal: controller.signal,
          source: dictionarySource(entry, fetched.value.modified),
        });
      });
      if (!ran) say(t("options_import_elsewhere"), "error");
      else if (stored === null && controller.signal.aborted) cancelled = true;
    }
  } catch (error) {
    say(t("options_add_dictionary_failed", error instanceof Error ? error.message : String(error)), "error");
  }

  if (stored === null) {
    // Cancelled, the model stays and nothing more is owed a sentence; failed,
    // the reason is said as the road said it - under the bar, whatever a
    // bubble showed, because its translation does not say it.
    run.owed = !cancelled;
    return cancelled ? t("reader_install_ready", pair) : t("reader_install_dictionary_failed", [pair, last]);
  }
  // A new book may vouch for forms the shelf did not before (D208) - the
  // settings page's own word to the background after a dictionary arrives.
  if (settings.underlineForms) void webext().runtime.sendMessage({ kind: Message.LIST_PHRASES }).catch(() => {});
  return t("reader_install_ready_dictionary", pair);
}

/**
 * The doors to the table of contents, shown only over a document that has
 * one: the menu's row (D117), in the stuck bar, where it stays in reach
 * however far the text has gone, and the button in the page's foot (D278),
 * which is there with the bar folded away - read by pages, with the count
 * shown. The button stands out of the strip's flow, so showing it re-cuts
 * nothing. The pagers carried an icon for the contents too until D270 took
 * the pagers away.
 */
function updateTocButtons() {
  const none = docToc.length === 0;
  if (navToc !== null) navToc.hidden = none;
  if (footToc !== null) footToc.hidden = none;
}

/**
 * The map of the document on screen (D117), read off the rendered blocks
 * the moment they stand - nothing stored and nothing asked of storage: for
 * an article the screen is the source. The blocks come from the dissolving
 * walk (see `tocBlocks` for why), and the entries' `blockIndex` names a
 * place in that walk - resolved back to an element, never to a child of
 * `contentRoot()`, whose numbering the wrapper makes a different thing.
 *
 * @returns {import("../lib/book/toc.js").TocEntry[]}
 */
function articleToc() {
  const root = contentRoot();
  tocBlocks = root === null ? [] : [...packableBlocks(root)];
  return cappedToc(
    renderedEntries(
      tocBlocks.map((block) => ({
        localName: block.localName,
        text: block.textContent ?? "",
      })),
      0,
    ),
  );
}

/**
 * Where the reading stands in the table of contents: the last row at or
 * before the part and block on screen, -1 before the first. What the dialog
 * marks and lands its focus on - opened mid-book it answers "where am I"
 * before "where next".
 *
 * @returns {number}
 */
function currentTocRow() {
  if (shown === null) return -1;
  if (shown.origin !== "book") {
    // An article's entries index the dissolved walk, where the top-block
    // arithmetic of a book's parts says nothing - but every heading is an
    // element on this very screen, so the headings themselves answer: the
    // last one that has reached the reading line is the section being read.
    const line = textFold() + 2;
    let current = -1;
    for (const [index, entry] of docToc.entries()) {
      const rect = tocBlocks[entry.blockIndex]?.getBoundingClientRect();
      if (rect !== undefined && rect.top <= line) current = index;
    }
    return current;
  }
  const part = shownSegment();
  const block = topBlockIndex() ?? 0;
  let current = -1;
  for (const [index, entry] of docToc.entries()) {
    if (entry.segmentIndex < part || (entry.segmentIndex === part && entry.blockIndex <= block)) {
      current = index;
    }
  }
  return current;
}

/**
 * Opens the table of contents over the document: rows built fresh from
 * `docToc`, the titles entering as text only - they are the text's own
 * words. Depth is measured from the shallowest heading the document uses,
 * so one written all in h2 reads flat rather than uniformly indented.
 */
function openTocDialog() {
  if (tocDialog === null || tocRows === null || docToc.length === 0) return;
  let shallowest = 3;
  for (const entry of docToc) shallowest = Math.min(shallowest, entry.level);
  const current = currentTocRow();
  tocRows.replaceChildren(
    ...docToc.map((entry, index) => {
      const row = document.createElement("button");
      row.type = "button";
      row.dataset["index"] = String(index);
      row.dataset["depth"] = String(entry.level - shallowest);
      if (isPlace(entry)) {
        // A place (D271): the first words standing there, and how far into
        // the book that is - what a chapter's title says by itself. The
        // words are the book's and may run the other way.
        row.setAttribute("data-place", "");
        const words = document.createElement("span");
        words.className = "toc-words";
        words.dir = "auto";
        words.textContent = entry.title;
        const percent = document.createElement("span");
        percent.className = "toc-percent";
        percent.textContent = t("reader_percent", entry.percent.toLocaleString());
        row.append(words, percent);
      } else {
        row.textContent = entry.title;
      }
      if (index === current) row.setAttribute("aria-current", "true");
      return row;
    }),
  );
  tocDialog.showModal();
  const focus = current >= 0 ? tocRows.children[current] : tocRows.firstElementChild;
  if (focus instanceof HTMLElement) {
    // By hand rather than letting focus scroll "nearest": the current
    // chapter mid-list, not clinging to the box's edge. The offsets share
    // the dialog as their positioned ancestor, so the difference is the
    // row's place inside the scrolling rows.
    focus.focus({ preventScroll: true });
    tocRows.scrollTop = Math.max(
      0,
      focus.offsetTop - tocRows.offsetTop - (tocRows.clientHeight - focus.offsetHeight) / 2,
    );
  }
}

/** Puts the dialog away, wherever the closing came from - a row, the X,
 *  Esc, the backdrop, or the view changing under it. */
function closeTocDialog() {
  if (tocDialog !== null && tocDialog.open) tocDialog.close();
}

/**
 * One row pressed: the chapter with its heading under the bar. The part
 * already on screen - which is every jump an article can ask for - is
 * landed by scroll alone: a re-render is a repaint, and on e-ink a repaint
 * is a flash. A book's other part takes the same road as a pressed quote
 * (D108), with the heading's block as the target.
 *
 * @param {import("../lib/book/toc.js").TocEntry} entry
 */
function jumpToTocEntry(entry) {
  const target = shown;
  if (target === null) return;
  if (target.origin !== "book") {
    // An article's entry names an element of the dissolved walk; the
    // landing is a reading position like any scroll's, written at once so
    // a tab closed right after the jump reopens on the section. (A live
    // page has no row to write, and the save itself knows that.)
    if (scrollToRect(tocBlocks[entry.blockIndex]?.getBoundingClientRect())) savePositionNow();
    return;
  }
  if (entry.segmentIndex === target.segmentIndex) {
    if (scrollToBlock(entry.blockIndex)) savePositionNow();
    return;
  }
  void openBook(target.url, entry.segmentIndex, {
    segmentIndex: entry.segmentIndex,
    block: entry.blockIndex,
  });
}

/**
 * Builds the table of contents a book imported before D116 never got, from
 * the headings that survived in its stored blocks - once, on an open of the
 * book, and written back so every later open just reads it. The reading is
 * not held up: every segment fetch is an await, and the part on screen
 * renders before this starts. `setBookToc` re-reads the row in its own
 * transaction, so a book deleted mid-scan stays deleted and a faster tab's
 * scan stands; failure leaves `toc` null, and the next open tries again.
 *
 * @param {import("../lib/store/book.js").BookMeta} book
 */
async function backfillToc(book) {
  if (tocScansRunning.has(book.id)) return;
  tocScansRunning.add(book.id);
  try {
    /** @type {import("../lib/book/toc.js").TocEntry[]} */
    const entries = [];
    for (let index = 0; index < book.segmentCount; index += 1) {
      const segment = await getBookSegment(book.id, index);
      // A torn segment reads as absent; the list keeps what is readable.
      if (segment !== null) entries.push(...headingEntries(segment.blocks, index));
    }
    const toc = cappedToc(entries);
    if (!(await setBookToc(book.id, toc))) return;
    if (shown !== null && shown.origin === "book" && shown.url === book.id) {
      // The scan may have found nothing to list - then the book is owed its
      // places (D271), like any book without headings.
      dressBookToc(book, toc);
    }
  } catch {
    // A closed database or a torn book: no TOC today, another try at the
    // next open.
  } finally {
    tocScansRunning.delete(book.id);
  }
}

/**
 * What a book's places are remembered under: the id, and the three numbers
 * that change when the text under an id does.
 *
 * @param {import("../lib/store/book.js").BookMeta} book
 * @returns {string}
 */
function placesKey(book) {
  return `${book.id}|${book.segmentCount}|${book.totalChars}|${book.addedAt}`;
}

/**
 * The contents of a book on screen, from its row: its chapters - or, for a
 * book kept in more than one stretch whose text has no headings to list,
 * its places (D271, `wantsPlaces`). Places already read in this tab stand
 * at once; otherwise the chapters' (empty) list stands, the menu's row
 * stays hidden, and `readPlaces` brings the list in behind the reading.
 *
 * @param {import("../lib/store/book.js").BookMeta} book
 * @param {import("../lib/book/toc.js").TocEntry[] | null} toc the book's
 *   table as it stands now - the row's, or the one a scan just wrote
 */
function dressBookToc(book, toc) {
  docToc = toc ?? [];
  if (wantsPlaces(toc, book.segmentCount)) {
    const known = bookPlaces.get(placesKey(book));
    if (known === undefined) void readPlaces(book);
    else if (known.length > 1) docToc = known;
  }
  updateTocButtons();
}

/**
 * Reads the places of a book without headings (D271): every stretch fetched
 * once, as the TOC scan fetches them, and only its first words kept - so a
 * long book never stands whole in memory. It starts in the page's first
 * quiet moment, because the open it follows still has a text to lay out and
 * a position to land on; each fetch after that is an await, and the page
 * keeps breathing between them. A stretch without words (pictures only)
 * gets no row, and fewer than two rows are no list to move about by.
 *
 * @param {import("../lib/store/book.js").BookMeta} book
 */
async function readPlaces(book) {
  const key = placesKey(book);
  if (placeScansRunning.has(key)) return;
  placeScansRunning.add(key);
  try {
    await quietMoment();
    /** @type {import("../lib/book/toc.js").PlaceEntry[]} */
    const places = [];
    for (let index = 0; index < book.segmentCount; index += 1) {
      const segment = await getBookSegment(book.id, index);
      // A torn segment reads as absent; the list keeps what is readable.
      const place = segment === null ? null : placeEntry(segment.blocks, index, book.segmentCount);
      if (place !== null) places.push(place);
    }
    bookPlaces.set(key, places);
    // Still this book on screen, in whichever of its stretches by now - and
    // still without chapters of its own to show.
    if (places.length > 1 && shown !== null && shown.origin === "book" && shown.url === book.id && docToc.length < 2) {
      docToc = places;
      updateTocButtons();
    }
  } catch {
    // A closed database or a torn book: no places today, another try at the
    // next open - nothing was remembered.
  } finally {
    placeScansRunning.delete(key);
  }
}

/**
 * A book from before the count (D226) gets it now: every part read once,
 * behind the reading, and the sum written to the row - which is what stops
 * the next open from summing again. The parts are read one at a time, as
 * the TOC scan reads them, so a long book never stands whole in memory.
 *
 * @param {BookMeta} book
 * @returns {Promise<boolean>} whether the row was filled by this scan
 */
async function backfillWords(book) {
  if (wordScansRunning.has(book.id)) return false;
  wordScansRunning.add(book.id);
  try {
    let words = 0;
    for (let index = 0; index < book.segmentCount; index += 1) {
      const segment = await getBookSegment(book.id, index);
      // A torn part reads as absent; the row keeps the count of what is readable.
      if (segment !== null) words += wordsIn(segment.blocks.join(""));
    }
    return await setBookWords(book.id, words);
  } catch {
    // A closed database or a torn book: no count today, another try at the
    // next open.
    return false;
  } finally {
    wordScansRunning.delete(book.id);
  }
}

/**
 * A promise of the page's next quiet moment - or of the deadline, on a page
 * that never has one (`whenIdle`).
 *
 * @returns {Promise<void>}
 */
function quietMoment() {
  return new Promise((resolve) => whenIdle(() => resolve(), LENGTH_PASS_TIMEOUT));
}

/**
 * The rows from before the count (D226) filled behind the list, once: each
 * read in one of the page's quiet moments and written through the same
 * doors an open would use - an article's text counted as the header counts
 * it, a book's parts summed as its open sums them. The list is drawn first,
 * and from the light rows alone, as always; this is the one pass that reads
 * documents nobody opened, each once and never again once its row carries
 * the number (the row is what stops the next pass, on this page and in any
 * other tab - the writes take only a row without one). A row that will not
 * count is left as it is and not asked again on this page. When the pass
 * ends with something filled and the list still on screen, the list is
 * drawn again so the numbers show.
 *
 * Why not leave the old rows to their next open: the rows without a number
 * are exactly the texts nobody has opened yet - the ones a reader chooses
 * among by length (Michał's smoke of PR #391).
 *
 * @param {import("./list-view.js").LibraryEntry[]} entries the list as it
 *   was just drawn
 */
async function fillLengths(entries) {
  const owed = uncounted(entries, lengthsTried);
  if (owed.length === 0 || lengthPassRunning) return;
  lengthPassRunning = true;
  let filled = 0;
  try {
    for (const entry of owed) {
      lengthsTried.add(entry.url);
      // The list, or whatever somebody opened meanwhile, comes first.
      await quietMoment();
      try {
        if (entry.kind === "book") {
          const book = await getBook(entry.url);
          if (book !== null && book.words === undefined && (await backfillWords(book))) filled += 1;
        } else {
          const saved = await getArticle(entry.url);
          if (saved !== null && saved.words === undefined && (await setWords(entry.url, wordsIn(saved.content)))) {
            filled += 1;
          }
        }
      } catch {
        // A closed database or a torn row: the row stays as it is.
      }
    }
  } finally {
    lengthPassRunning = false;
  }
  if (filled > 0 && library !== null && !library.hidden) await refreshLibrary();
}

/**
 * Opens a book at one of its segments - the remembered one when no segment
 * is asked for, which is what a press in the list means. The same round trip
 * and epoch guard as a saved article; the render is `renderArticle` whole,
 * so the panel, the bubble, the underlines and the voice work in a segment
 * exactly as they do in an article.
 *
 * @param {string} id
 * @param {number} [wanted] a specific segment - the neighbour rows' press
 * @param {MarkTarget | BlockTarget | SearchTarget | EndTarget | import("./picture-gallery.js").PicturePlace} [target] a spot
 *   to land on instead of the reading position: a mark for the highlights
 *   page's press (D108), a block for a table-of-contents row (D116), a
 *   found phrase for a search row's (D119), the last page for a page turned
 *   back past a part's first (D233), a picture's place for the press under
 *   it (D319) - each asking for its own segment through `wanted` as well
 */
async function openBook(id, wanted, target) {
  const turn = ++epoch;
  const [book, position, marks] = await Promise.all([
    getBook(id),
    getPosition(id),
    getMarks(id).catch(() => []),
  ]);
  if (turn !== epoch) return;
  if (book === null) {
    // Gone under us - deleted from another reader tab. The list knows.
    await refreshLibrary();
    return;
  }

  const remembered =
    position !== null && position.segmentIndex < book.segmentCount ? position.segmentIndex : 0;
  const index = Math.min(Math.max(0, wanted ?? remembered), book.segmentCount - 1);
  const segment = await getBookSegment(id, index);
  if (turn !== epoch) return;
  if (segment === null) {
    // A book whose row outlived its text - torn beyond rendering.
    showNotice(t("reader_book_unreadable"));
    if (shown === null) await showLibrary();
    return;
  }
  // This part's pictures and no other's (D183): a part without any costs
  // nothing, and one that cannot read its pictures opens without them.
  const pictures = await getBookPictures(id, segment.pictures ?? [], book.pictures ?? null).catch(
    () => [],
  );
  if (turn !== epoch) return;

  const shownSet = shownPictureSet(pictures);
  renderArticle({
    origin: "book",
    url: id,
    title: book.title,
    credit: book.author === null ? {} : { byline: book.author },
    dir: null,
    lang: book.lang,
    link: null,
    segment: { index, count: book.segmentCount },
    // The length its head states is the whole book's (D270) - the stretch on
    // screen is nothing the reader was ever told about. Null until a book
    // from before the count has had its sum (D226, below).
    words: book.words ?? null,
    // Our own rebuilt markup, stored at import - and still not trusted back:
    // parsed inert and rebuilt through the allowed list again.
    source: new DOMParser().parseFromString(segment.blocks.join(""), "text/html").body,
    pictures: shownSet.resolve,
    answer: book.pair ?? null,
  });
  placeOpened(id, position);
  shownPictures = shownSet.addresses;
  shownBookRows = new Map(pictures.map((row) => [row.src, row.index]));
  const frame = bookFrame({ index, count: book.segmentCount });
  showSegmentNav({ index, count: book.segmentCount });
  showBookNote(frame.head ? book : null);
  dressBookToc(book, book.toc);
  // A row from before the TOC existed is owed its scan (D116) - behind the
  // reading, never in its way.
  if (book.toc === null) void backfillToc(book);
  // A book from before the count (D226) is owed its sum the same way.
  if (book.words === undefined) void backfillWords(book);
  // The whole book's marks, painted for the part on screen; a turned part
  // reloads them fresh, which is also what keeps two reader tabs honest.
  docMarks = marks;
  repaintMarks();
  // Same order as `openSaved`, for the same reason: everything that takes
  // room above the text lays out before the scroll that has to land on it.
  const rendered = shown;
  await refreshActions();
  if (shown !== rendered) return;
  const landed =
    target === undefined
      ? false
      : "folded" in target
        ? scrollToSearchHit(target)
        : "start" in target
          ? scrollToTargetMark(target)
          : "end" in target
            ? landOnLastPage() || landAtEnd()
            : "src" in target
              ? landOnPicture(target)
              : scrollToBlock(target.block);
  if (!landed) restorePosition(position, index);
  // Same reason as `openSaved`: the open winds the position row's clock. For
  // a book this also writes which part is on screen, so a part reached with
  // Next and left without a scroll is still the part the book reopens at -
  // and another part than the remembered one is a move.
  readerMoved = landed || index !== remembered;
  savePositionNow();
}

/**
 * How the highlights page names a mark across the reopen (D108): the fields
 * that place it, not the object - the list on screen is a different read of
 * the database than the one the open just made. The start alone identifies
 * it: two marks sharing a start cannot survive `placeMark`.
 *
 * @typedef {{ segmentIndex: number, start: { block: number, offset: number }, text?: string }} MarkTarget
 */

/**
 * How a table-of-contents row names its chapter across the part turn (D116):
 * the block its heading stands in. The shape a mark's target takes when
 * there is no mark - just a place to land.
 *
 * @typedef {{ segmentIndex: number, block: number }} BlockTarget
 *
 * The last page of a part (D233): where a turn back from the first page of
 * the next one lands, read by pages. Never asked for by the scroll layout.
 *
 * @typedef {{ end: true }} EndTarget
 */

/**
 * How a search row names its hit across the reopen (D119): the block in the
 * reading position's numbering, the span in that block's prose, and the
 * folded query - the proof the landing holds the text to.
 *
 * @typedef {{ segmentIndex: number, block: number, from: number, to: number,
 *   folded: string }} SearchTarget
 */

/**
 * The search wash's registry name (D119), styled in `reader.css`. One range,
 * worn until the first deliberate act.
 */
const SEARCH_WASH = "reread-search";

/**
 * Disarms the standing wash's one-shot listeners, or nothing to disarm.
 *
 * @type {(() => void) | null}
 */
let disarmSearchWash = null;

/**
 * Washes the found phrase and arms its leaving: the first tap or key takes
 * it away - never a timer, because a fade is a repaint for its own sake, and
 * on e-ink a flash. The render clears it too, like every paint on this page.
 *
 * @param {Range} range
 */
function washSearchHit(range) {
  clearSearchWash();
  if (!highlightsSupported()) return;
  CSS.highlights.set(SEARCH_WASH, new Highlight(range));
  const clear = () => clearSearchWash();
  window.addEventListener("pointerdown", clear, { once: true, capture: true });
  window.addEventListener("keydown", clear, { once: true, capture: true });
  disarmSearchWash = () => {
    window.removeEventListener("pointerdown", clear, true);
    window.removeEventListener("keydown", clear, true);
  };
}

/** The wash off the registry and its listeners disarmed - idempotent. */
function clearSearchWash() {
  if (disarmSearchWash !== null) {
    disarmSearchWash();
    disarmSearchWash = null;
  }
  unregisterHighlight(SEARCH_WASH);
}

/**
 * Scrolls the just-rendered document to one search hit and washes it - the
 * mark guard's bargain held the other way around: the hit is re-proven by
 * finding its own phrase in the prose on screen, and when the text moved
 * since the scan, the nearest occurrence stands in. A phrase no longer in
 * its block lands on the block alone, unwashed; false only when even the
 * block is gone, and the caller falls back to the reading position.
 *
 * @param {SearchTarget} target
 * @returns {boolean}
 */
function scrollToSearchHit(target) {
  const root = contentRoot();
  const text = root === null ? null : proseTextOf(root, target.block);
  if (root === null || text === null) return false;
  /** @type {{ start: number, end: number } | null} */
  let best = null;
  for (const span of hitsInText(text, target.folded)) {
    if (best === null || Math.abs(span.start - target.from) < Math.abs(best.start - target.from)) {
      best = span;
    }
  }
  if (best === null) return scrollToBlock(target.block);
  const range = rangeWithin(root, target.block, best.start, best.end);
  if (range === null) return scrollToBlock(target.block);
  washSearchHit(range);
  return scrollToRect(range.getClientRects()[0] ?? range.getBoundingClientRect());
}

/**
 * Scrolls the just-rendered document to one of its marks. The painted range
 * knows exactly where the quote sits; a mark the guard refused to paint (or
 * an engine without the registry) still has its start block to land on. False
 * when the mark is not in the document's list at all - deleted since its row
 * was drawn - and the caller falls back to the reading position.
 *
 * A refusal is said out loud (D151): the arrow promised a wash, and a reader
 * landing on plain prose has to hear why - the page's text no longer reads
 * the quote at its anchor, the way a page corrected since it was highlighted
 * does not (Michał's T625: a price changed under the quote). The notice
 * stands in the stuck chrome, so it is read here and not at a top of the
 * page the landing has just scrolled away from; it is raised before the
 * landing is measured, because `chromeFold` grows by its height. An engine
 * without the registry promised no wash and is told nothing.
 *
 * @param {MarkTarget} target
 * @returns {boolean}
 */
function scrollToTargetMark(target) {
  const mark =
    docMarks.find(
      (one) =>
        one.segmentIndex === target.segmentIndex && comparePoints(one.start, target.start) === 0,
    ) ??
    // A mark healed since its row was drawn (D169) stands at another anchor
    // now; its quote is the same, and the heal paints one quote of a segment
    // only where it stands once.
    docMarks.find(
      (one) =>
        target.text !== undefined &&
        one.segmentIndex === target.segmentIndex &&
        one.text === target.text,
    );
  if (mark === undefined) return false;
  const root = contentRoot();
  const range = paintedRangeOf(mark);
  if (range === null && root !== null && quoteOfSpan(mark, root) !== mark.text) {
    showNotice(t("reader_mark_text_changed"));
    offerMarkRemoval(mark);
  }
  const rect =
    range?.getClientRects()[0] ?? root?.children[mark.start.block]?.getBoundingClientRect();
  if (rect === undefined) return false;
  // The quote's first line under the stuck bar, the position restore's own
  // landing - plus a breath of air, so the wash reads as found, not clipped.
  landAt(rect.top + window.scrollY);
  return true;
}

/**
 * The landing every table-of-contents jump shares (D116): the named spot's
 * first line under the stuck bar, plus the found mark's own breath of air.
 * False when there is nothing there to land on, and the caller decides what
 * that falls back to.
 *
 * @param {DOMRect | undefined} rect
 * @returns {boolean}
 */
function scrollToRect(rect) {
  if (rect === undefined) return false;
  landAt(rect.top + window.scrollY);
  return true;
}

/**
 * Every landing's last step: the named spot's line under the stuck bar with
 * a breath of air - or, read by pages (D233), the page that line stands on,
 * squared and curtained, because a page shown off its top is no page.
 *
 * @param {number} docY the spot, in document coordinates
 */
function landAt(docY) {
  readerMoved = true;
  if (landOnPageOf(docY)) return;
  scrollTo(0, Math.max(0, docY - chromeFold() - 8));
}

/**
 * Scrolls the just-rendered part to one of its top-level blocks - the
 * heading a book's table-of-contents row named (D116). False when the block
 * is not there to land on - a torn row's entry - and the caller falls back
 * to the reading position.
 *
 * @param {number} block
 * @returns {boolean}
 */
function scrollToBlock(block) {
  return scrollToRect(contentRoot()?.children[block]?.getBoundingClientRect());
}

/**
 * The neighbouring stretch of the book in the same tab, no navigation and
 * no animation: the one after opens at its first line, the one before at
 * its END (D270) - the text runs on both ways, so going back arrives where
 * the earlier text left off, the way a page turned back does. The position
 * of the stretch being left was flushed by `renderArticle` before its blocks
 * went away.
 *
 * @param {number} step
 */
function turnSegment(step) {
  const target = shown;
  if (target === null || target.origin !== "book") return;
  const next = target.segmentIndex + step;
  if (next < 0 || next >= target.segmentCount) return;
  if (step < 0) void openBook(target.url, next, { end: true });
  else void openBook(target.url, next);
}

/**
 * The stretch of a book the voice is waiting for (D274), from the moment it
 * read the one before to its end until the open it asked for has settled:
 * what `renderArticle` tells the carried render by. Null at every other
 * moment, so no other render of any document is ever taken for it.
 *
 * @type {{ url: string, index: number } | null}
 */
let voiceCarry = null;

/**
 * The voice has come to the end of the text on screen (`onFinished`, D274).
 * Over a long book that is the end of a stretch, not of the book - a border
 * the listener was never told about (D270) - so the reading goes on into
 * what follows: the text just heard is counted as finished, exactly as
 * "Continue reading" under it counts it (D209); the next stretch opens at
 * its first line, which read by pages is its first page shown as every
 * landing is shown, with no turn signalled (D251 - nobody turned anything);
 * and once it has laid out and landed the voice is told to read on.
 *
 * The answer to the voice is whether the text it waited for is what stands
 * on the screen. An open that was overtaken - a row of the contents pressed
 * in the gap, the way back to the list, the book deleted in another tab -
 * answers no, and the reading ends where another document has not already
 * ended it.
 *
 * @returns {boolean} whether there is more of this document, and it is on
 *   its way
 */
function carryReadingOn() {
  const target = shown;
  if (target === null || target.origin !== "book") return false;
  const next = target.segmentIndex + 1;
  if (next >= target.segmentCount) return false;
  countFinished();
  const awaited = { url: target.url, index: next };
  voiceCarry = awaited;
  void openBook(target.url, next)
    .catch(() => undefined)
    .then(() => {
      // A later carry has its own answer coming; this one is only ours to
      // give while it is still the one awaited.
      if (voiceCarry !== awaited) return;
      voiceCarry = null;
      carryOnReading(
        shown !== null &&
          shown.origin === "book" &&
          shown.url === awaited.url &&
          shown.segmentIndex === awaited.index,
      );
    });
  return true;
}

/**
 * The room on screen: stamped on the body, where the stylesheet reads which
 * rules the column lives under - and the one place a sheet left hanging
 * under the bar is taken down (D253).
 *
 * A press inside the chrome is the panels' own business (their toggles
 * decide), so the press that closes a panel by landing outside it never
 * reaches the way back standing in the bar: the arrow changed the room with
 * the Aa panel open, and the whole change happened behind it (Michał's
 * report, 2026-09-18). The menu's rows had been closing their panel by
 * hand, one door at a time, and history's own steps - Back, a forward step,
 * the system's edge gesture - had no press to close anything at all. The
 * rule is about a room changing, so it is said where the room changes
 * rather than on each of the doors.
 *
 * @param {"doc" | "list" | "marks" | "cloud"} room
 */
function enterView(room) {
  document.body.dataset["view"] = room;
  followCloudCopy();
  // Whatever the last press asked for, this is what stands now, and a reload
  // finds it (D400). Over a text it is the text's own say (`renderArticle`).
  if (room !== "doc") pressAnswered();
  // The word about the list (D335) is said over the list and leaves with it.
  // So does the word about syncing (D381), and the next visit may have one.
  if ((noticeOffer === "list" || noticeOffer === "cloud") && room !== "list") hideNotice();
  // And what has come from the cloud by itself (D407).
  if ((noticeOffer === "came" || noticeOffer === "deletions") && room !== "list") hideNotice();
  if (room !== "list") listWordSaid = false;
  offerLists.close();
  closePanels();
}

/**
 * The teardown the list and the highlights page share: whatever document
 * stood here leaves the screen whole - its pending position save taken, its
 * voice stopped, its pen put away, its dressing removed.
 */
function leaveDocView() {
  epoch += 1;
  if (shown !== null) documentLeft = true;
  // Before `shown` moves: the pending save is about the article on screen.
  flushPosition();
  keptPlace = null;
  shown = null;
  // A save of pictures was pressed on the article leaving the screen, and
  // is stopped with it (D145); the pictures it showed are given back - the
  // one shown over the window (D318) first, being one of them.
  closePicture();
  if (picturesTask !== null) picturesTask.controller.abort();
  for (const address of shownPictures) URL.revokeObjectURL(address);
  shownPictures = [];
  // The article being read aloud is leaving the screen, and a voice reading a
  // page nobody can see is the extension talking to itself. A quote a row's
  // speaker was reading goes with it when the highlights page is the one
  // being left.
  forgetReading();
  stopMarkSpeech();
  updateListen();
  updateChromeTab();
  // An open footnote was about the text leaving the screen.
  hideNotePopover();
  // The pen goes away with the article: the list has nothing to mark, and
  // whatever paint stood was about blocks no longer on screen.
  setMarker(false);
  docMarks = [];
  clearMarkPaint();
  showNoteBadges();
  if (article !== null) article.hidden = true;
  if (actions !== null) actions.hidden = true;
  if (actionsEnd !== null) actionsEnd.hidden = true;
  // The bar's way back stands outside the action rows, so hiding them does
  // not take it along; the highlights page shows it again on its own terms.
  if (toLibraryButton !== null) toLibraryButton.hidden = true;
  if (originalLink !== null) originalLink.hidden = true;
  // The menu's pictures row (D145) is the document's as well, and stands
  // outside the action rows like the bar's way back: over the list and the
  // highlights page there is nothing to download or remove (Michał's
  // report, 2026-09-05 - the row of the article just left stood over the
  // list, count and all).
  if (navPictures !== null) navPictures.hidden = true;
  if (navPicturesHint !== null) navPicturesHint.hidden = true;
  if (navGallery !== null) navGallery.hidden = true;
  // The export rows (D229) are the document's too, and stand outside the
  // action rows for the same reason.
  if (navExportEpub !== null) navExportEpub.hidden = true;
  if (navExportMarkdown !== null) navExportMarkdown.hidden = true;
  // And so are the document's two acts in the menu (D272), its note row
  // (D282), its rename row (D307) and its tags row (D331).
  if (navMarkRead !== null) navMarkRead.hidden = true;
  if (navDelete !== null) navDelete.hidden = true;
  if (navNote !== null) navNote.hidden = true;
  if (navTitle !== null) navTitle.hidden = true;
  if (navTags !== null) navTags.hidden = true;
  showSegmentNav(null);
  showBookNote(null);
  docToc = [];
  tocBlocks = [];
  updateTocButtons();
  closeTocDialog();
  // The search leaves with its document (D119): the wash was over blocks
  // now gone, and the held hits were that text's.
  clearSearchWash();
  closeDocSearch();
  resetDocSearch();
  // The curtain and the page count were the document's (D233); over a list
  // there are no pages, and the window scrolls as it always did.
  refreshCurtain();
}

/**
 * The list as the view. A step back onto it - from a document, from the
 * highlights - comes with `keepPlace` and finds the window where it stood
 * when the list was left (`listPlace`, D313); every other way in starts at
 * the top. The place is set twice: at once, over the rows still standing
 * from the last visit, so the first paint is already there - on e-ink a
 * list drawn at its top and then moved is two flashes - and again after
 * the refresh, which may have made the list shorter than the place.
 *
 * @param {{ keepPlace?: boolean }} [visit]
 */
async function showLibrary(visit) {
  const place = visit?.keepPlace === true ? listPlace : 0;
  listPlace = 0;
  // The line under the search field is this visit's (D315): a list opened
  // from its top starts without it; a step back finds it as it was left,
  // so the rows stand where the kept place says.
  if (visit?.keepPlace !== true) searchEntered = false;
  leaveDocView();
  enterView("list");
  marksShown = null;
  if (marksSection !== null) marksSection.hidden = true;
  // The menu must not list the room it stands in: on the list view its list
  // row hides, leaving the pages that really are elsewhere. The search row
  // is the open document's and hides with it - the list has its filter.
  if (navLibrary !== null) navLibrary.hidden = true;
  if (navMarks !== null) navMarks.hidden = false;
  if (navSearch !== null) navSearch.hidden = true;
  if (library !== null) library.hidden = false;
  document.title = t("reader_title");
  showSearchOptions();
  scrollTo(0, place);
  await refreshLibrary();
  void refreshBackupLine().then(openTransferTab);
  if (place > 0) scrollTo(0, place);
  // Back from a document, and not into the next one by now (D406).
  if (documentLeft && document.body.dataset["view"] === "list") {
    documentLeft = false;
    cloudCopy.sendByItself();
  }
  // The list on screen, by whatever way (D407).
  cloudCopy.receiveByItself();
}

/**
 * The window's place on the list, kept on the way out of it (D313) - to a
 * document, to the highlights, to the copy's page - for the step back to
 * return to. Nothing while the list is not what stands on screen: a document
 * left for another has no place on the list to keep.
 */
function keepListPlace() {
  if (library !== null && !library.hidden) listPlace = scrollY;
}

/**
 * The highlights page as the view (D108): the same room-turning the list
 * does, with the quotes standing where the rows of titles stand. A visit
 * through a menu row is `fresh` - the filter and the page start over - while
 * a history step back onto the page keeps both, so browsing quote by quote
 * does not retype its search.
 *
 * @param {string | null} scope one document's quotes, or everybody's
 * @param {{ fresh?: boolean }} [visit]
 */
async function showMarks(scope, { fresh = false } = {}) {
  keepListPlace();
  leaveDocView();
  enterView("marks");
  marksShown = { scope };
  // A report of the last visit's export is that visit's; the lines start
  // clear, the transfer sections' way - and a file offered on the last
  // visit is not offered on this one.
  marksNotesStatus("");
  if (fresh) {
    marksQuery = "";
    marksPage = 1;
    if (marksFilter !== null) marksFilter.value = "";
  }
  if (library !== null) library.hidden = true;
  // The list really is elsewhere from here, so the menu offers it; the
  // highlights row hides, being the room itself, and the search row hides
  // with the document it was about - this page has a filter of its own.
  if (navLibrary !== null) navLibrary.hidden = false;
  if (navMarks !== null) navMarks.hidden = true;
  if (navSearch !== null) navSearch.hidden = true;
  if (marksSection !== null) marksSection.hidden = false;
  // The way back in the bar: one step through history, to whatever the page
  // was opened over - the list, or the document whose menu led here. The
  // label starts as the list and the refresh renames it once the scoped
  // document's title is read.
  if (toLibraryButton !== null) toLibraryButton.hidden = false;
  setBackDoor(t("reader_back_to_list"), t("reading_list"));
  document.title = `${t("reader_marks_title")} - re/read`;
  // The quotes are reading text (D109): the learning side moves its ground
  // to the rows, so the underlines, the recall tap and the selection bubble
  // work on a kept passage exactly as they do in the article it came from.
  rootReadingSide(marksRowsList);
  scrollTo(0, 0);
  await refreshMarks();
}

/** @returns {boolean} whether the copy's page is the view on screen */
const cloudOnScreen = () => document.body.dataset["view"] === "cloud";

/**
 * The page of the copy in the reader's cloud as the view (D370). A sending
 * or a download goes on whatever view is on screen, so nothing here starts
 * or ends one: the page is shown as `cloud-copy.js` holds it.
 *
 * @param {import("../lib/reader/history-state.js").CloudState["over"]} over
 */
function showCloud(over) {
  keepListPlace();
  leaveDocView();
  enterView("cloud");
  marksShown = null;
  if (library !== null) library.hidden = true;
  if (marksSection !== null) marksSection.hidden = true;
  if (navLibrary !== null) navLibrary.hidden = false;
  if (navMarks !== null) navMarks.hidden = false;
  if (navSearch !== null) navSearch.hidden = true;
  if (toLibraryButton !== null) toLibraryButton.hidden = false;
  if (over === "doc") setBackDoor(t("back_to_reading"), t("back_to_reading"));
  else if (over === "marks") setBackDoor(t("reader_marks_back"), t("reader_marks_title"));
  else setBackDoor(t("reader_back_to_list"), t("reading_list"));
  document.title = `${t("cloud_title")} - re/read`;
  scrollTo(0, 0);
  void cloudCopy.refresh();
}

/**
 * What the keyboard goes back to when the reader returns to the list from
 * the copy's page: the door it was opened by.
 *
 * @type {HTMLElement | null}
 */
let cloudOpener = null;

/**
 * The copy's page opened by one of its doors - a real step, as the
 * highlights are, so Back returns to what stood here.
 *
 * @param {HTMLElement | null} opener
 */
function openCloud(opener) {
  hideNotice();
  // A page read live has no entry of its own: under this one lies the list.
  const over = marksShown !== null ? "marks" : shown !== null && shown.origin !== "live" ? "doc" : "list";
  cloudOpener = opener;
  history.pushState(cloudState(over), "");
  showCloud(over);
  // The door pressed is out of sight now, and the focus with it.
  cloudTitle?.focus({ preventScroll: true });
}

/**
 * The settings where a cloud is connected, over the list. Whoever goes
 * there has heard the word about syncing (D381), by its own button or by a
 * door that says the same, so it is answered for and not said again.
 */
function setUpCloud() {
  if (noticeOffer === "cloud") hideNotice();
  if (!settings.cloudWordSaid) void answerCloudWord();
  openRoom("settings", "cloud-copy");
}

/**
 * One of the list's two doors to the sync (D383): the cloud beside the
 * page's name, the button of the part under Import and export. Both stand
 * with a connection and without one, and lead where the next step is.
 *
 * @param {HTMLElement | null} door
 */
function onCloudDoor(door) {
  if (cloudHere === true) openCloud(door);
  else setUpCloud();
}

/**
 * The order the list stands in (D330), as the settings hold it - read
 * fresh while this page's own copy of the settings has not arrived: the
 * first list can be drawn before it, and a list drawn in the default order
 * and then again in the chosen one is two flashes on e-ink. The select
 * over the list is set to the answer either way.
 *
 * @returns {Promise<import("../lib/config.js").LibrarySort>}
 */
async function chosenSort() {
  const sort = settingsAdopted
    ? settings.librarySort
    : await readConfig().then(
        (config) => config.librarySort,
        () => settings.librarySort,
      );
  if (librarySort !== null) librarySort.value = sort;
  return sort;
}

async function refreshLibrary() {
  if (libraryEmpty === null || libraryRows === null) return;
  // Whatever the browser deleted comes back from its copies before the list
  // reads - the highlights first (`marks-backup.js`, whose rule wants an
  // empty library), then the reading list itself where its copy is on
  // (`library-copy.js`). Five counts on every ordinary refresh - and, once
  // per page, the copy completed with whatever the library holds that the
  // copy does not (D146): a reading list saved while the copy was off, or
  // before it was on by default.
  await restoreMarks();
  await restoreLibrary();
  await completeLibraryCopy();
  // One list, two stores: books enter dressed as rows (`bookEntry`), with
  // their positions read in bulk - fifty rows must not mean fifty lookups.
  // Every document's note (D283) only while the list is being searched:
  // the search finds a document by its note. The plain list - every visit,
  // every step back - reads the notes of the rows it shows, below (D308),
  // and never the whole highlights store.
  const searching = libraryQuery.trim().length > 0;
  const [metas, books, positions, notes, sort] = await Promise.all([
    listArticles(),
    listBooks(),
    allPositions(),
    searching ? allDocNotes().catch(() => new Map()) : Promise.resolve(new Map()),
    chosenSort(),
  ]);
  const entries = [
    ...metas.map((meta) => articleEntry(meta, positions.get(meta.url) ?? null, notes.get(meta.url))),
    ...books.map((book) => bookEntry(book, positions.get(book.id) ?? null, notes.get(book.id))),
  ];
  const view = libraryView(entries, {
    segment,
    query: libraryQuery,
    page: libraryPage,
    sort,
    locale: uiLocale(),
    tags: libraryTags,
  });
  libraryPage = view.page;
  // The filter as the list held it (D332): a tag that left its last
  // document is no tag, and no filter.
  libraryTags = view.tags;
  tagView = { facets: view.facets, common: view.common, tags: view.tags };
  // The plain list shows each row's note too (D308), read for the rows on
  // this page and no others - fifty at most, in one transaction. A search
  // has read every note already: it finds a document by its note.
  const rows =
    searching || view.rows.length === 0
      ? view.rows
      : await docNotesFor(view.rows.map((row) => row.url))
          .catch(() => new Map())
          .then((notes) =>
            view.rows.map((row) => {
              const note = notes.get(row.url);
              return note === undefined ? row : { ...row, note };
            }),
          );
  // The selection held to the list as it stands (D152), and what this read
  // found kept for the ticks that follow it.
  picked = keptPicks(picked, entries);
  libraryShown = { selectable: view.selectable, metas, bookRows: books, sort };

  // Each tab wears its whole segment's count - the entire half of the list,
  // not the page or the filter's slice, so the two labels always add up to
  // everything saved.
  for (const button of librarySegments?.querySelectorAll("button[data-segment]") ?? []) {
    const which = button.getAttribute("data-segment");
    button.setAttribute("aria-pressed", String(which === segment));
    const label =
      which === Segment.READ
        ? t("reader_segment_read_count", view.read.toLocaleString())
        : t("reader_segment_unread_count", view.unread.toLocaleString());
    button.textContent = label;
  }

  // "3 of 12 documents for …" while the filter narrows the segment down,
  // in the saved phrases page's own words (D313; it said a bare "3 of 12"):
  // the tabs already carry the whole counts, so with no filter there is
  // nothing to say - and the line the count stands on (D330) is not there.
  // Narrowed by tags alone (D332) the same count stands without the words
  // it has none of; the chosen tags follow it on the line (`renderTagFilter`).
  const filtering = libraryQuery.trim().length > 0;
  const tagged = tagFilterOn(view.tags);
  if (libraryCount !== null) {
    libraryCount.textContent = filtering
      ? plural(view.inSegment, "reader_filter_status", [view.matching.toLocaleString(), libraryQuery.trim()])
      : tagged
        ? plural(view.inSegment, "reader_narrowed_status", [view.matching.toLocaleString()])
        : "";
  }
  if (libraryNarrowed !== null) libraryNarrowed.hidden = !filtering && !tagged;
  placeHow(entries.length === 0);

  if (view.rows.length === 0) {
    // Two kinds of nothing, two answers: a segment with nothing in it gets a
    // sentence, a filter that ruled everything out gets the sentence quoting
    // the query and the one button that undoes it - and, while the search
    // has looked at titles alone, the button that takes the same words to
    // the saved texts (D313): the box for it stands two lines up, and
    // "nothing matches" read as the whole answer.
    libraryEmpty.replaceChildren();
    if (view.asked > 0) {
      // A third kind of nothing (D332): the words - or no words - left
      // rows, and the tags left none of them. Its own sentence, and the
      // press that takes the tags off; the words stay.
      const sentence = document.createElement("p");
      sentence.textContent = t("reader_tags_no_match");
      const clear = document.createElement("button");
      clear.type = "button";
      clear.textContent = t("reader_tags_filter_clear");
      clear.addEventListener("click", () => void pressTagFilter(NO_TAG_FILTER, null));
      libraryEmpty.append(sentence, clear);
    } else if (view.inSegment > 0) {
      const sentence = document.createElement("p");
      sentence.textContent = t("reader_filter_no_match", libraryQuery);
      const clear = document.createElement("button");
      clear.type = "button";
      clear.textContent = t("reader_filter_clear");
      clear.addEventListener("click", () => {
        clearLibrarySearch();
        libraryFilter?.focus();
        void refreshLibrary();
      });
      libraryEmpty.append(sentence, clear);
      if (librarySearchToggle !== null && !librarySearchToggle.checked && isSearchableQuery(libraryQuery)) {
        const deeper = document.createElement("button");
        deeper.type = "button";
        deeper.textContent = t("reader_library_search_toggle");
        deeper.addEventListener("click", () => {
          if (librarySearchToggle === null) return;
          // The box's own road: ticked by hand it runs the deep search over
          // the field's words, and so does this press.
          librarySearchToggle.checked = true;
          librarySearchToggle.dispatchEvent(new Event("change"));
        });
        libraryEmpty.append(deeper);
      }
    } else {
      libraryEmpty.textContent = emptySentence(entries.length, segment);
    }
    libraryEmpty.hidden = false;
  } else {
    libraryEmpty.hidden = true;
  }

  libraryRows.replaceChildren(...rows.map(libraryRow));
  renderTagFilter();
  renderPickLine();
  // The word about the list (D335), while it is owed: over the list as it
  // was just drawn.
  listDocuments = entries.length;
  offerListWord();
  // And the word about syncing (D381), where that one is not owed.
  offerCloudWord();
  renderLibraryPager(view);
  applyLibrarySearchVisibility();
  // The rows from before the count (D226), filled behind the list once it
  // stands - never before: the list is drawn from the light rows alone.
  void fillLengths(entries);
}

/** What a press on a tag's button does, in the panel and on the narrowed line alike. */
const tagPresses = {
  onTag: (/** @type {string} */ name) => void pressTagFilter(withTagPressed(libraryTags, name), name),
  onUntagged: () => void pressTagFilter(withUntaggedPressed(libraryTags), null),
};

/**
 * The filter by tags drawn from what the last refresh found (D332): the
 * door on the list's line - there only over a reading list that has a tag
 * - the list that drops from it while it is open, and the chosen tags on
 * the line that says what the reading list is narrowed to. No store is
 * read here: opening the drop-down and typing in its field are this alone.
 *
 * Inside the selection the door is away with the list's line, and the
 * drop-down with it; the chosen tags stay on their line, so the filter is
 * seen there and can be taken off.
 */
function renderTagFilter() {
  const view = tagView;
  const any = view !== null && view.facets.tags.length > 0;
  if (libraryTagsButton !== null) {
    libraryTagsButton.hidden = !any;
    libraryTagsButton.setAttribute("aria-expanded", String(any && tagPanelOpen));
    libraryTagsButton.toggleAttribute("data-on", view !== null && tagFilterOn(view.tags));
  }
  const open = view !== null && any && tagPanelOpen && !picking;
  if (libraryTagPanel !== null) libraryTagPanel.hidden = !open;
  if (libraryTagList !== null) {
    if (view === null || !open) {
      panelNames = [];
      libraryTagList.replaceChildren();
    } else {
      // The field stands only over a tab with more tags than the box
      // shows, and what it held before it left counts for nothing.
      const crowded = view.common.length > PANEL_ROWS;
      if (libraryTagFind !== null) {
        libraryTagFind.hidden = !crowded;
        if (!crowded) libraryTagFind.value = "";
      }
      const tags = panelTags(view.facets.tags, view.common, libraryTagFind?.value ?? "");
      panelNames = tags.map((tag) => tag.name);
      // The rows are drawn anew at every press; the box stays where it
      // was scrolled to, under the finger that pressed.
      const at = libraryTagList.scrollTop;
      libraryTagList.replaceChildren(...tagPanelRows(tags, view.facets.untagged, tagPresses));
      libraryTagList.scrollTop = at;
    }
  }
  if (libraryChosen !== null) {
    libraryChosen.replaceChildren(...(view === null ? [] : chosenTagButtons(view.tags, tagPresses)));
  }
  // One chosen tag is taken off by its own cross; from two, one press takes them all.
  if (libraryTagsClear !== null) libraryTagsClear.hidden = view === null || view.tags.tags.length < 2;
}

/**
 * A press that changes the filter by tags (D332): the list is narrowed at
 * once - this is the press D173 asks for - from its first page, and the
 * texts' results, where they stand, are searched again in the documents
 * the tags now leave. The drop-down stays open, for the next tag, with the
 * letters typed in its field: the row that was pressed is still there,
 * ticked, which is the answer to the press. The focus goes back to that
 * row's box: the rows are drawn anew, and a keyboard would be left on
 * nothing.
 *
 * @param {import("./list-view.js").TagFilter} next
 * @param {string | null} name the tag pressed; null for "No tags" and for the whole filter taken off
 */
async function pressTagFilter(next, name) {
  const fromPanel = libraryTagList?.contains(document.activeElement) === true;
  libraryTags = next;
  libraryPage = 1;
  if (librarySearchShown()) await startLibrarySearch(libraryQuery, libraryTags);
  await refreshLibrary();
  if (!fromPanel || libraryTagList === null) return;
  const at = name === null ? panelNames.length : panelNames.findIndex((one) => tagKey(one) === tagKey(name));
  const box = libraryTagList.children[at]?.querySelector("input");
  if (box instanceof HTMLElement) box.focus({ preventScroll: true });
}

/**
 * The drop-down shut, and what its field held forgotten: the next opening
 * starts from the whole list of tags.
 *
 * @param {boolean} [toDoor] whether the focus goes back to the button -
 *   after Escape, so a keyboard is not left on a row that is gone
 */
function closeTagPanel(toDoor = false) {
  if (!tagPanelOpen) return;
  tagPanelOpen = false;
  if (libraryTagFind !== null) libraryTagFind.value = "";
  renderTagFilter();
  if (toDoor) libraryTagsButton?.focus();
}

/**
 * The filter by tags taken back whole, the drop-down shut - for a visit to
 * the list that starts over (D306). The caller redraws.
 */
function forgetTagFilter() {
  libraryTags = NO_TAG_FILTER;
  tagPanelOpen = false;
  if (libraryTagFind !== null) libraryTagFind.value = "";
}

/**
 * The list as a door named for it opens it (D306, D332): no words in the
 * search, no tags chosen.
 */
function startListOver() {
  clearLibrarySearch();
  forgetTagFilter();
}

/**
 * Every tag of the reading list with the number of documents that have it,
 * read from the stores as they stand (D333).
 *
 * @returns {Promise<import("./tags-manage.js").TagUse[]>}
 */
async function readingListTags() {
  const [metas, books] = await Promise.all([listArticles(), listBooks()]);
  return tagUse(
    [...metas, ...books].map((row) => row.tags),
    uiLocale(),
  );
}

/**
 * A change to one tag written to every document that has it (D333): a new
 * name, or no tag. One write a document, through the writers the Tags
 * window has, which also patch the list's copy - so on a reading list of
 * hundreds of tagged documents this takes a moment, and `onStep` says how
 * far it is. A write that does not land stops the rest and throws: the
 * documents already written keep the change, the others keep the tag, and
 * the same act made again finishes the job.
 *
 * @param {string} name the tag
 * @param {(tags: readonly string[]) => readonly string[]} change a document's tags after the change
 * @param {(done: number, all: number) => void} onStep
 * @returns {Promise<void>}
 */
async function retagDocuments(name, change, onStep) {
  const [metas, books] = await Promise.all([listArticles(), listBooks()]);
  const docs = [
    ...metas
      .filter((meta) => hasTag(meta.tags ?? [], name))
      .map((meta) => ({ kind: /** @type {const} */ ("article"), id: meta.url, tags: meta.tags ?? [] })),
    ...books
      .filter((book) => hasTag(book.tags ?? [], name))
      .map((book) => ({ kind: /** @type {const} */ ("book"), id: book.id, tags: book.tags ?? [] })),
  ];
  let done = 0;
  // One press, one moment (D356): every document the change reaches says
  // its tags were changed when the reader pressed.
  const at = Date.now();
  for (const doc of docs) {
    const next = change(doc.tags);
    if (doc.kind === "book") await setBookTags(doc.id, next, at);
    else await setArticleTags(doc.id, next, at);
    done += 1;
    onStep(done, docs.length);
  }
}

/**
 * The window that renames and deletes tags (D333), opened from the foot of
 * the filter's list. Each act writes to the documents, then the list under
 * the window is drawn again from what the stores hold - whether or not
 * every write landed - and the window is handed the tags as they now
 * stand, with whether the whole change was written. The filter follows a
 * rename: a chosen tag keeps being chosen under
 * its new name; a deleted one leaves the filter by the rule of every tag
 * that no document has (`keptTagFilter`).
 */
async function onTagManagePress() {
  closeTagPanel();
  /** @type {import("./tags-manage.js").TagUse[]} */
  let tags;
  try {
    tags = await readingListTags();
  } catch {
    showNotice(t("reader_list_write_failed"));
    return;
  }
  if (tags.length === 0) return;
  /**
   * @param {() => Promise<void>} write
   * @param {() => void} [after] what follows a write that landed
   */
  const settled = async (write, after) => {
    let landed = true;
    try {
      await write();
      after?.();
    } catch {
      landed = false;
    }
    await refreshLibrary();
    return { tags: await readingListTags(), landed };
  };
  openTagsManage({
    tags,
    acts: {
      rename: (from, to, onStep) =>
        settled(
          () => retagDocuments(from, (worn) => renamedTags(worn, from, to), onStep),
          () => {
            if (!hasTag(libraryTags.tags, from)) return;
            libraryTags = { ...libraryTags, tags: [...renamedTags(libraryTags.tags, from, to)] };
          },
        ),
      remove: (name, onStep) => settled(() => retagDocuments(name, (worn) => withoutTag(worn, name), onStep)),
    },
  });
}

/**
 * The selection bar's Tags (D332): the tags dialog over the ticked
 * documents. A tag all of them have stands pressed, a tag some of them
 * have stands half filled and is left as each document has it unless it
 * is pressed. The rows are read fresh, as for one document: Save writes
 * each document's whole set.
 */
async function onPickTagsPress() {
  if (picked.size === 0) return;
  /** @type {{ kind: "article" | "book", id: string, tags: readonly string[] }[]} */
  let docs;
  /** @type {string[]} */
  let all;
  try {
    const [metas, books] = await Promise.all([listArticles(), listBooks()]);
    docs = [
      ...metas
        .filter((meta) => picked.has(meta.url))
        .map((meta) => ({ kind: /** @type {const} */ ("article"), id: meta.url, tags: meta.tags ?? [] })),
      ...books
        .filter((book) => picked.has(book.id))
        .map((book) => ({ kind: /** @type {const} */ ("book"), id: book.id, tags: book.tags ?? [] })),
    ];
    all = commonTags(
      [...metas, ...books].map((row) => row.tags),
      uiLocale(),
    );
  } catch {
    showNotice(t("reader_list_write_failed"));
    return;
  }
  if (docs.length === 0) return;
  const shared = sharedTags(docs.map((doc) => doc.tags));
  openTagsDialog({
    title: plural(docs.length, "reader_pick_count"),
    tags: shared.all,
    mixed: shared.some,
    all,
    save: (worn, mixed) => void applyPickedTags(docs, worn, mixed),
  });
}

/**
 * What the dialog over the ticked documents left, written to each of them
 * (D332): one write a document whose tags change, none for the others.
 * The selection stays as it was - the tags were one act over it, and the
 * next may follow. The notice when a write does not land; the list is
 * drawn again either way, from what the stores now hold.
 *
 * @param {readonly { kind: "article" | "book", id: string, tags: readonly string[] }[]} docs
 * @param {readonly string[]} worn the tags left on
 * @param {readonly string[]} mixed the tags left as each document has them
 */
async function applyPickedTags(docs, worn, mixed) {
  let failed = false;
  // One press, one moment (D356).
  const at = Date.now();
  for (const doc of docs) {
    const next = withShared(doc.tags, worn, mixed);
    if (sameTags(doc.tags, next)) continue;
    try {
      if (doc.kind === "book") await setBookTags(doc.id, next, at);
      else await setArticleTags(doc.id, next, at);
    } catch {
      failed = true;
    }
  }
  if (failed) showNotice(t("reader_list_write_failed"));
  await refreshLibrary();
}

/**
 * The selection's furniture drawn from what is held (D152): the Select
 * button, or in its place the bar - the Select all box in one of its three
 * states over the rows it covers, and the count of everything ticked - and
 * the export buttons under the list, which say what they will take. Called
 * by the refresh and by every tick; no store is read here.
 */
function renderPickLine() {
  // The bar stands where the whole line stood (D313) - the line's box and
  // no other, so the rows under it keep their place on the way in and out;
  // until then only the button stepped aside, and the emptied line's margin
  // with the bar's own frame pushed the list six pixels down. Nothing to
  // choose from greys the button, the way Export greys over an empty list.
  if (libraryTools !== null) libraryTools.hidden = picking;
  if (libraryPickToggle !== null) {
    libraryPickToggle.disabled = libraryShown.metas.length + libraryShown.bookRows.length === 0;
  }
  if (libraryPickLine !== null) libraryPickLine.hidden = !picking;
  if (libraryPickAll !== null) {
    const state = pickedState(libraryShown.selectable, picked);
    libraryPickAll.checked = state === "all";
    libraryPickAll.indeterminate = state === "some";
    libraryPickAll.disabled = libraryShown.selectable.length === 0;
  }
  // "Select all (96)": how many the box covers, said before the press - the
  // tab as the filter left it, every page of it (D152).
  if (libraryPickAllLabel !== null) {
    libraryPickAllLabel.textContent = t("reader_pick_all_count", libraryShown.selectable.length.toLocaleString());
  }
  if (libraryPickCount !== null) {
    libraryPickCount.textContent = plural(picked.size, "reader_pick_count");
  }
  // The two acts over what is ticked, each wearing the count: greyed with
  // nothing ticked - and the deletion while it runs - never taken away.
  if (libraryPickExport !== null) {
    libraryPickExport.textContent = t("reader_pick_export", picked.size.toLocaleString());
    libraryPickExport.title = t("reader_pick_export_title");
    libraryPickExport.disabled = picked.size === 0;
  }
  if (libraryPickTags !== null) {
    libraryPickTags.textContent = t("reader_pick_tags", picked.size.toLocaleString());
    libraryPickTags.disabled = picked.size === 0;
  }
  if (libraryPickDelete !== null) {
    // A tick moved while Delete was asking takes the question back: the
    // number it asked about is no longer the number it would delete.
    if (libraryPickDelete.hasAttribute("data-armed")) disarmDelete();
    libraryPickDelete.textContent = t("reader_pick_delete", picked.size.toLocaleString());
    libraryPickDelete.disabled = picked.size === 0 || pickDeleting;
  }
  renderExportControls();
}

/**
 * The offline promise's fold where it belongs (D313): over the list and
 * unfolded while the list holds nothing - the first visit it was written
 * for - and under the list, as the reader left it, once there is a row to
 * read. Moved, not doubled: one fold, one state.
 *
 * @param {boolean} empty whether the list holds no document at all
 */
function placeHow(empty) {
  if (libraryHow === null) return;
  const home = empty ? libraryHowTop : libraryHowEnd;
  if (home === null || libraryHow.parentElement === home) return;
  home.append(libraryHow);
  // Unfolded on the way up and folded again on the way down - it was opened
  // for an empty list, not by the reader - and left alone in between, so a
  // fold the reader closed over an empty list stays closed.
  libraryHow.open = empty;
}

/**
 * The bar's Delete asking (D313): the list's two presses on one spot, over
 * every ticked document at once. The question is the page's own "Sure?" -
 * short, so the bar does not grow a line under the finger - in the width
 * the counted word held, and the number is said to a screen reader.
 */
function armPickDelete() {
  if (libraryPickDelete === null) return;
  disarmDelete();
  libraryPickDelete.style.minWidth = `${libraryPickDelete.offsetWidth}px`;
  libraryPickDelete.setAttribute("data-armed", "");
  libraryPickDelete.textContent = t("reader_delete_confirm");
  libraryPickDelete.setAttribute("aria-label", plural(picked.size, "reader_pick_delete_confirm_aria"));
}

/**
 * The confirmed press on the bar's Delete (D313): every ticked document
 * leaves the database, one after another - articles and books alike, on
 * this tab or the other, on this page of the list or another, which is
 * what the count on the button said. A write that fails stops the walk
 * and says so; what was deleted before it stays deleted, and the refresh
 * shows the list as it now is. The mode stays open: its bar is where the
 * press was, and the count back at nothing is the answer to it.
 */
async function deletePicked() {
  if (pickDeleting || picked.size === 0) return;
  const books = new Set(libraryShown.bookRows.map((book) => book.id));
  pickDeleting = true;
  disarmDelete();
  renderPickLine();
  let gone = 0;
  try {
    for (const url of [...picked]) {
      // The reader's own deletion, remembered with its moment (D359).
      if (books.has(url)) await deleteBook(url, Date.now());
      else {
        await deleteArticle(url, Date.now());
        // This tab may be the live page's own: Back onto it must not keep
        // it again (D124).
        setKeepDeclined(url, true);
      }
      picked.delete(url);
      gone += 1;
    }
  } catch {
    showNotice(t("reader_list_write_failed"));
  }
  pickDeleting = false;
  await refreshLibrary();
  void refreshBackupLine();
  // What the press did, said where a screen reader listens for the count;
  // to the eye the rows are gone and the tabs count fewer.
  if (gone > 0 && libraryPickCount !== null) {
    libraryPickCount.textContent = plural(gone, "reader_pick_deleted");
  }
  // The button is greyed now and would drop the focus on the body.
  libraryPickAll?.focus();
}

/**
 * The selection closed (D152): the ticks are dropped - closing means the
 * mode is over, not that the choice is kept for a next time nobody can
 * see - the rows lose their boxes, and focus goes back to the button that
 * opened it. The cross's press and Escape (D313).
 */
function closePick() {
  picking = false;
  picked = new Set();
  // What the selection's export said went with the selection (D387).
  exportStatus("");
  void refreshLibrary().then(() => libraryPickToggle?.focus());
}

/**
 * The Export button and the boxes under the list, over what they will
 * take: the whole list, or - inside the selection (D152) - the ticked
 * documents, articles and books alike (D218), which the section's heading
 * then counts.
 *
 * Exporting nothing would download an empty file; the button says so
 * first. The pictures kept with articles (D145) ride in the file only
 * when asked: the row stands while some article going has any, and says
 * how many and what they take - the size the file will grow by, before
 * the press. A ticked book goes with its pictures whatever the box says:
 * they are the book's own, out of its .epub, and cannot be downloaded
 * again the way an article's can.
 *
 * While an export writes (`exportBusy`), all three buttons wait and the
 * pressed one says so in its own word - the answer to the press, where the
 * press was.
 */
function renderExportControls() {
  const { metas } = libraryShown;
  const going = picking ? metas.filter((meta) => picked.has(meta.url)) : metas;
  // Inside the selection the section is about the ticked documents alone
  // (D386): its heading says so and how many they are, and the stylesheet
  // leaves out what speaks of the whole list (`data-scope`). Under that
  // heading the buttons say the formats alone, names no language changes:
  // "Export as Markdown (.md)" three abreast took four lines on a phone.
  if (transferSection !== null) transferSection.dataset["scope"] = picking ? "selection" : "everything";
  if (transferTitle !== null) {
    transferTitle.textContent = picking ? t("reader_export_selected", picked.size.toLocaleString()) : t("transfer_heading");
  }
  renderTransferTab();
  if (exportButton !== null) {
    // Outside the selection the export is the backup of everything (D213),
    // which always has something to write - the settings at the least.
    exportButton.disabled = exportBusy !== null || (picking && picked.size === 0);
    exportButton.textContent = exportBusy === "backup" ? t("action_exporting") : picking ? "re/read (.zip)" : t("action_export");
    if (picking) exportButton.setAttribute("aria-labelledby", "transfer-title library-export");
    else exportButton.removeAttribute("aria-labelledby");
  }
  // The selection's own two buttons (D229): every ticked document as a
  // file of its own - the book file, or the text page; greyed with nothing
  // ticked, and while files are being written. Outside the selection they
  // hide: the whole list as separate files is nobody's ask, and the backup
  // is one file.
  if (exportEpubButton !== null) {
    exportEpubButton.hidden = !picking;
    exportEpubButton.disabled = picked.size === 0 || documentExport || exportBusy !== null;
    exportEpubButton.textContent = exportBusy === "epub" ? t("action_exporting") : "EPUB";
  }
  if (exportMarkdownButton !== null) {
    exportMarkdownButton.hidden = !picking;
    exportMarkdownButton.disabled = picked.size === 0 || documentExport || exportBusy !== null;
    exportMarkdownButton.textContent = exportBusy === "markdown" ? t("action_exporting") : "Markdown";
  }
  const kept = going.reduce(
    (sum, meta) =>
      meta.pictures === undefined
        ? sum
        : { count: sum.count + meta.pictures.count, bytes: sum.bytes + meta.pictures.bytes },
    { count: 0, bytes: 0 },
  );
  if (exportPicturesRow !== null) exportPicturesRow.hidden = kept.count === 0;
  if (exportPicturesLabel !== null) {
    // The count with its unit, a middle dot, the size: two bare numbers
    // in one bracket read as one number (Michał, 2026-09-13).
    exportPicturesLabel.textContent = plural(kept.count, "reader_export_pictures", [megabytes(kept.bytes)]);
  }
  // The books' box (D218): outside the selection alone - inside it the
  // ticks decide which books go - and only while there is a book to
  // offer. The label counts them and what they take, text and pictures,
  // off the light rows.
  const shelf = booksAccount(libraryShown.bookRows);
  if (exportBooksRow !== null) exportBooksRow.hidden = picking || shelf.count === 0;
  if (exportBooksLabel !== null) {
    exportBooksLabel.textContent = plural(shelf.count, "reader_export_books", [megabytes(shelf.bytes)]);
  }
  followCloudCopy();
}

/**
 * The section's two halves (D387): the one whose tab is pressed. Inside the
 * selection there is only the export (Michał's call) - the heading says so,
 * and a tab that led to an import of everything would lead out of the mode.
 * `transferTab` stands still meanwhile, so closing the selection brings back
 * the half that was open before it.
 */
function renderTransferTab() {
  const shown = picking ? "export" : transferTab;
  if (transferTabs !== null) transferTabs.hidden = picking;
  for (const button of transferTabs?.querySelectorAll("button[data-transfer]") ?? []) {
    button.setAttribute("aria-pressed", String(button.getAttribute("data-transfer") === shown));
  }
  if (transferImport !== null) transferImport.hidden = shown !== "import";
  if (transferExport !== null) transferExport.hidden = shown !== "export";
}

/**
 * The half the section opens on when the list appears: the import, or the
 * export when its line about the last backup presses (`exportFirst`). Never
 * against the reader: once anything in the section was pressed - a tab, a
 * button whose report may still stand there - it stays where it is.
 *
 * @param {boolean} exportLeads
 */
function openTransferTab(exportLeads) {
  if (transferTouched) return;
  transferTab = exportLeads ? "export" : "import";
  renderTransferTab();
}

/**
 * The copy's page (D370), told whether it is the one on screen, whether a
 * room stands over it (D396), and whether a file is being written or read
 * here, which Send and Download wait for.
 */
function followCloudCopy() {
  cloudCopy.follow({
    here: cloudOnScreen(),
    covered: roomShown !== null,
    busy: exportBusy !== null || importBusy,
    reading: document.body.dataset["view"] === "doc",
  });
}

/**
 * Everything a sending says about this device (D364), read at the press:
 * the backup's own reads without the articles' texts and without the
 * settings.
 *
 * @returns {Promise<import("../lib/cloud/state.js").Library>}
 */
async function cloudLibrary() {
  const [articles, books, positions, phrases, docs, config, removed, removedPhrases] = await Promise.all([
    listArticles(),
    listBooks(),
    allPositions(),
    allPhrases(),
    marksDocs(() => true),
    readConfig(),
    listRemoved(),
    listRemovedPhrases(),
  ]);
  const now = Date.now();
  return {
    app: webext().runtime.getManifest().version,
    now,
    device: config.deviceName,
    articles,
    books,
    positions,
    phrases,
    highlights: docs.map(copyDocOf),
    removed: keptRemovals([...removed, ...removedPhrases], now),
  };
}

/**
 * The line under Export (D288): when the backup was last written and how
 * much more is here since, off the stamp the export leaves and four counts -
 * the articles and the books as the list just read them, the phrases as one
 * count off their store, the highlights summed over their rows. Refreshed
 * when the list appears and after what changes the counts on this page - an
 * export, an import, a deletion - not on every refresh of the list: a page
 * turned or a segment switched changes nothing the line says, and the
 * highlights' rows are the one read here the plain list does not make
 * (D283).
 *
 * @returns {Promise<boolean>} whether the line is one to open the export's tab for (D387)
 */
async function refreshBackupLine() {
  if (lastBackupLine === null) return false;
  const [stamp, here] = await Promise.all([readExportStamp(), heldHere()]);
  const now = Date.now();
  const reminder = backupReminder(stamp, here, now, uiLocale());
  lastBackupLine.hidden = reminder === null;
  lastBackupLine.textContent = reminder?.text ?? "";
  if (reminder?.due === true) lastBackupLine.dataset["tone"] = "due";
  else delete lastBackupLine.dataset["tone"];
  const since = [...libraryShown.metas.map((meta) => meta.savedAt), ...libraryShown.bookRows.map((book) => book.addedAt)];
  const oldest = since.reduce((/** @type {number | null} */ first, at) => (first === null || at < first ? at : first), null);
  return exportFirst(reminder?.due === true, stamp, oldest, now);
}

/**
 * What the device holds now, in the four parts the export stamp counts
 * (D288): the articles and the books as the list just read them, the
 * phrases as one count off their store, the highlights summed over their
 * rows. A store that will not answer counts as empty - the line under
 * Export then says nothing rather than something wrong.
 *
 * @returns {Promise<{ phrases: number, articles: number, books: number, highlights: number }>}
 */
async function heldHere() {
  const [phrases, rows] = await Promise.all([
    phraseTotal().catch(() => 0),
    allMarksRows().catch(() => ({ marks: new Map(), notes: new Map() })),
  ]);
  let highlights = 0;
  for (const marks of rows.marks.values()) highlights += marks.length;
  return { phrases, articles: libraryShown.metas.length, books: libraryShown.bookRows.length, highlights };
}

/**
 * Which furniture the list area shows (D119): the plain list, or the deep
 * search's results standing in its place. Runs after every list refresh -
 * the refresh decides the plain elements' own hidden flags, and this hides
 * them again wholesale while results stand; segments and rows are unhidden
 * on the way back because no refresh ever touches those two.
 */
function applyLibrarySearchVisibility() {
  const on = librarySearchShown();
  if (on) {
    // The selection's door and line (D152) go with the rows: the results
    // wear no boxes, and a mode with nothing to tick would only confuse.
    // Whatever is ticked already waits for the rows to come back.
    const plain = [
      librarySegments,
      libraryTools,
      libraryTagPanel,
      libraryNarrowed,
      libraryEmpty,
      libraryRows,
      libraryPager,
      libraryPickLine,
    ];
    for (const element of plain) {
      if (element !== null) element.hidden = true;
    }
    // The chosen tags stay over the results (D332): the texts were
    // searched in the documents the tags left, and a reader has to see
    // that, and be able to take a tag off. The count beside them is the
    // plain list's and goes.
    if (libraryNarrowed !== null) libraryNarrowed.hidden = !tagFilterOn(libraryTags);
    if (libraryCount !== null) libraryCount.hidden = true;
  } else {
    if (librarySegments !== null) librarySegments.hidden = false;
    if (libraryRows !== null) libraryRows.hidden = false;
    // The list's line comes back only outside the mode: inside it the bar
    // has its place, and the refresh has just said which of the two stands.
    if (libraryTools !== null) libraryTools.hidden = picking;
    if (libraryCount !== null) libraryCount.hidden = false;
  }
  if (librarySearchSection !== null) librarySearchSection.hidden = !on;
}

/**
 * The Search button beside the field (D173), there once the field has been
 * entered (`showSearchOptions`): greyed while a press would do nothing, lit
 * while the list stands behind the field's words - the cue that a press is
 * wanted. The rule itself lives in `list-view.js`, under test.
 */
function updateSearchControls() {
  if (librarySearchGo === null || librarySearchToggle === null) return;
  const { enabled, stale } = searchButtonState({
    query: libraryFilter?.value ?? "",
    applied: libraryQuery,
    texts: librarySearchToggle.checked,
  });
  librarySearchGo.disabled = !enabled;
  if (stale) librarySearchGo.setAttribute("data-stale", "");
  else librarySearchGo.removeAttribute("data-stale");
  showSearchOptions();
}

/**
 * The line with the box for the saved texts, and the Search button at the
 * field's end, standing or not (D315, D382; the rule is
 * `searchOptionsShown` in list-view.js, under test). Called by everything
 * that moves one of the rule's four hands: the field entered, its words,
 * the box, the texts' results. One rule for both, so that the field gives
 * up the button's width in the same moment the line arrives, and never
 * while words are typed (D173).
 */
function showSearchOptions() {
  const standing = searchOptionsShown({
    entered: searchEntered,
    query: libraryFilter?.value ?? "",
    texts: librarySearchToggle?.checked === true,
    results: librarySearchShown(),
  });
  if (librarySearchOptions !== null) librarySearchOptions.hidden = !standing;
  if (librarySearchGo !== null) librarySearchGo.hidden = !standing;
}

/**
 * One press on Search, however it came - the button, Enter in the box, or
 * the box ticked over a phrase (D173): the field's words become the list's,
 * over the titles and sites alone or over the saved texts too.
 */
async function pressLibrarySearch() {
  const query = libraryFilter?.value ?? "";
  if (librarySearchToggle?.checked === true) {
    if (!isSearchableQuery(query)) return;
    // The plain list under the results narrows to the same words, so
    // unticking the box lands on the titles' answer to the same question.
    libraryQuery = query;
    libraryPage = 1;
    // In the documents the chosen tags leave (D332).
    await startLibrarySearch(query, libraryTags);
    applyLibrarySearchVisibility();
  } else {
    if (query.trim().length === 0) return;
    if (librarySearchShown()) dismissLibrarySearch();
    libraryQuery = query;
    // A new question starts at the beginning - the clamp would only catch
    // a page that no longer exists.
    libraryPage = 1;
    await refreshLibrary();
  }
  updateSearchControls();
}

/**
 * The question taken back from the list (D306): the deep results dismissed
 * and the plain list no longer narrowed, from its first page - the page
 * number was a place in the answer, not in the whole list. A list that was
 * not narrowed keeps its page. The field is left alone, and the caller
 * redraws whatever it has on screen.
 *
 * @returns {boolean} whether there was a question to take back
 */
function forgetLibrarySearch() {
  if (libraryQuery.length === 0 && !librarySearchShown()) return false;
  if (librarySearchShown()) dismissLibrarySearch();
  libraryQuery = "";
  libraryPage = 1;
  return true;
}

/**
 * The search taken back whole, the field with it (D306) - for the ways that
 * empty the field by script, which fires no `input`: the button under "no
 * match", and a visit to the list that starts over (`leaveToList`). The
 * cross and the Search button follow what the field now holds.
 */
function clearLibrarySearch() {
  forgetLibrarySearch();
  if (libraryFilter !== null) libraryFilter.value = "";
  libraryFilterCross?.refresh();
  updateSearchControls();
}

/**
 * @param {{ page: number, pages: number }} view
 */
function renderLibraryPager(view) {
  if (libraryPager === null) return;
  libraryPager.hidden = view.pages <= 1;
  if (libraryPageLabel !== null) {
    libraryPageLabel.textContent = t("pager_page_of", [
      view.page.toLocaleString(),
      view.pages.toLocaleString(),
    ]);
  }
  if (libraryPrev !== null) libraryPrev.disabled = view.page <= 1;
  if (libraryNext !== null) libraryNext.disabled = view.page >= view.pages;
}

/**
 * One row: the title as the way in, the details under it. The title
 * button's accessible name is the title alone, and a pseudo-element in the
 * stylesheet stretches its click over the whole row. Titles came from
 * somebody's page once, so they enter as text - the same `textContent`
 * rule as everywhere else.
 *
 * A row is its title and nothing to press beside it since D313. Delete
 * stood at every row's end until then: fifty of the same word down the
 * page's edge beside the titles, a destructive act as the one act a row
 * showed, and a column that took a quarter of a phone's width from the
 * titles. Deleting from the list is the selection's now - tick, then the
 * bar's Delete, asked twice - and a single document is deleted from its
 * own menu and action rows, as before.
 *
 * The detail line of a document that came as a file trades the site and
 * the date for its author.
 *
 * Inside the selection (D152) the row is a box and its label instead: the
 * title, stretched over the same cell, ticks the box - the whole row is the
 * target, which a finger needs more than a box does. A book's row wears
 * the box like an article's since D218: the selection's file carries both.
 *
 * @param {import("./list-view.js").LibraryEntry} entry
 */
function libraryRow(entry) {
  const item = document.createElement("li");
  item.className = "library-row";

  const text = document.createElement("div");
  text.className = "library-text";

  if (picking) {
    item.classList.add("library-row-pick");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "library-pick";
    box.id = `library-pick-${pickBoxes++}`;
    box.setAttribute("data-url", entry.url);
    box.checked = picked.has(entry.url);
    const label = document.createElement("label");
    label.className = "library-open";
    label.htmlFor = box.id;
    label.textContent = entry.title;
    text.append(label, detailLine(entry), ...noteLine(entry));
    item.append(box, text);
    return item;
  }

  const open = document.createElement("button");
  open.type = "button";
  open.className = "library-open";
  open.setAttribute("data-url", entry.url);
  open.setAttribute("data-kind", entry.kind);
  open.textContent = entry.title;

  text.append(open, detailLine(entry), ...noteLine(entry));

  item.append(text);
  return item;
}

/**
 * The reader's note under a row (D308): on every row whose document has
 * one, searched or not - the reader's own description of the document, and
 * the list is where a document is recognised. Folded to its first sentence
 * with the rest behind a chevron (`rowNote`). Until D308 the line stood
 * only under a row a search found by its note (D283).
 *
 * @param {import("./list-view.js").LibraryEntry} entry
 * @returns {HTMLElement[]} the line, or nothing to append
 */
function noteLine(entry) {
  return entry.note === undefined ? [] : [rowNote(entry.note)];
}

/**
 * Ids for the boxes of the selection (D152), one per rendered row and never
 * reused: a label finds its box by id, and the rows are rebuilt on every
 * refresh.
 */
let pickBoxes = 0;

/**
 * The line under a row's title: a few facts on one line, one mark between
 * them (`DETAIL_JOIN`). Which ones, is `rowSays`'s (`row-facts.js`).
 *
 * The line said more until D313 - the site with its `www.`, the words and
 * the minutes both - and on an e-ink reader's width it ran to a second
 * line under every row that had pictures or a place in it.
 *
 * @param {import("./list-view.js").LibraryEntry} entry
 */
function detailLine(entry) {
  const detail = document.createElement("span");
  detail.className = "library-item-detail";
  // Each fact a box of its own (`rowFacts`, D315), so a line too long for a
  // narrow screen breaks between facts and never leaves the mark that
  // parts them at a line's end. The place in the reading closes the line
  // in the text's own ink (`.library-item-progress`): what the eye looks
  // for when the question is where to go on. The reader's tags (D331)
  // stand before it, after what the document is.
  const { facts, progress } = rowSays(entry, { sort: libraryShown.sort, time: timeLabel });
  detail.append(rowFacts(facts, progress, entry.tags));
  return detail;
}

/**
 * The highlights page filled from the stores (D108) - the same three reads
 * the export makes: the marks, and the two lists that dress them in titles.
 * No document's content is ever opened for this; the quotes already live in
 * the marks' own rows. The rules of what shows are `marks-list.js`'s.
 */
async function refreshMarks() {
  if (marksRowsList === null || marksEmpty === null) return;
  // Whatever the browser deleted comes back from its copy before the page
  // reads; the copy is read too, for the titles of the documents that are
  // gone (`marks-backup.js`).
  await restoreMarks();
  const [metas, books, { marks, notes }, backup] = await Promise.all([
    listArticles(),
    listBooks(),
    allMarksRows().catch(() => ({ marks: new Map(), notes: new Map() })),
    readMarksBackup(),
  ]);
  const target = marksShown;
  // The view moved on while the database answered; the section is hidden,
  // and filling it would only shout into a closed room.
  if (target === null) return;
  const kept = keptTitles(backup);
  const rows = markRows(metas, books, marks, kept);
  const view = marksListView(rows, { scope: target.scope, query: marksQuery, page: marksPage });
  marksPage = view.page;
  marksOnScreen = view.rows;

  // The scoped page says whose quotes these are, and the back arrow names
  // the same document - the one step it takes leads there. A scope whose
  // document is gone keeps the arrow on the list, which is where the step
  // will land anyway once the entry beneath stops answering.
  const scopeTitle =
    target.scope === null
      ? null
      : (metas.find((meta) => meta.url === target.scope)?.title ??
        books.find((book) => book.id === target.scope)?.title ??
        null);
  if (marksDocLine !== null) {
    marksDocLine.hidden = scopeTitle === null;
    marksDocLine.textContent = scopeTitle ?? "";
  }
  if (scopeTitle !== null) setBackDoor(t("reader_back_to_doc", scopeTitle), scopeTitle);
  // The document's own note under its title (D282), while it has one and
  // the lists still name the document; textContent, the reader's words.
  const scopeNote = target.scope === null || scopeTitle === null ? undefined : notes.get(target.scope);
  marksScopeDoc = scopeTitle === null ? undefined : { title: scopeTitle, note: scopeNote };
  if (marksDocNote !== null) marksDocNote.hidden = scopeNote === undefined;
  if (marksDocNoteText !== null) marksDocNoteText.textContent = scopeNote ?? "";

  // The heading says which page this is (Michał's smoke, 2026-08-29): every
  // document's quotes, or one article's or one book's - the title line under
  // it then names the one. A scope nobody can name any more reads as an
  // article, the kind an address is.
  const scopeKind =
    target.scope === null
      ? null
      : metas.some((meta) => meta.url === target.scope)
        ? "article"
        : books.some((book) => book.id === target.scope)
          ? "book"
          : (kept.get(target.scope)?.kind ?? "article");
  const heading =
    scopeKind === null
      ? t("reader_marks_title_all")
      : scopeKind === "book"
        ? t("reader_marks_title_book")
        : t("reader_marks_title_article");
  if (marksTitle !== null) marksTitle.textContent = heading;
  document.title = `${heading} - re/read`;

  // Exporting nothing would download an empty file; the button says so
  // first - the transfer section's own rule, over this page's scope. The
  // link over the rows leads down to the button (D152/D153) - a long list
  // puts it a page away - and stands only while there is something to
  // write.
  // A document's note alone is a file too (D282): the notes page writes
  // it under the title, quotes or none.
  const nothingToWrite = view.total === 0 && scopeNote === undefined;
  if (marksExportButton !== null) marksExportButton.disabled = nothingToWrite;
  if (marksTransferLink !== null) marksTransferLink.hidden = nothingToWrite;

  // "3 of 12" while the filter narrows the page down, like the list's line.
  if (marksCount !== null) {
    const filtering = marksQuery.trim().length > 0;
    marksCount.hidden = !filtering;
    if (filtering) {
      marksCount.textContent = t("reader_filter_count", [
        view.matching.toLocaleString(),
        view.total.toLocaleString(),
      ]);
    }
  }

  if (view.rows.length === 0) {
    // Two kinds of nothing, two answers - the reading list's split: a filter
    // that ruled everything out quotes itself and offers the undo; a page
    // with nothing highlighted says so, in the scope's own words.
    marksEmpty.replaceChildren();
    if (view.total > 0) {
      const sentence = document.createElement("p");
      sentence.textContent = t("reader_marks_no_match", marksQuery);
      const clear = document.createElement("button");
      clear.type = "button";
      clear.textContent = t("reader_filter_clear");
      clear.addEventListener("click", () => {
        marksQuery = "";
        marksPage = 1;
        if (marksFilter !== null) {
          marksFilter.value = "";
          marksFilter.focus();
        }
        void refreshMarks();
      });
      marksEmpty.append(sentence, clear);
    } else if (target.scope === null) {
      // Nothing highlighted anywhere - and whoever is reading this may have
      // arrived through a menu on another page, never having held the pen.
      // The sentence says where highlights are made; the button under it is
      // the door to that place, by the menu's own walk (`leaveToList`).
      const sentence = document.createElement("p");
      sentence.textContent = t("reader_marks_empty");
      const toList = document.createElement("button");
      toList.type = "button";
      toList.textContent = t("reading_list");
      toList.addEventListener("click", () => leaveToList());
      marksEmpty.append(sentence, toList);
    } else {
      marksEmpty.textContent = t("reader_marks_empty_doc");
    }
    marksEmpty.hidden = false;
  } else {
    marksEmpty.hidden = true;
  }

  // The rows about to be replaced may hold an open bubble's phrase and the
  // selection under it - both stand down first (D109), the way a rendered
  // article drops the previous one's; then the underlines are found again
  // in the fresh rows.
  dismiss();
  marksRowsList.replaceChildren(
    ...view.rows.map((row, index) => markRowElement(row, index, target.scope === null)),
  );
  rescan();

  if (marksPager !== null) {
    marksPager.hidden = view.pages <= 1;
    if (marksPageLabel !== null) {
      marksPageLabel.textContent = t("pager_page_of", [
        view.page.toLocaleString(),
        view.pages.toLocaleString(),
      ]);
    }
    if (marksPrev !== null) marksPrev.disabled = view.page <= 1;
    if (marksNext !== null) marksNext.disabled = view.page >= view.pages;
  }
}

/**
 * One of a quote row's act buttons: a drawn glyph cloned from its template,
 * the act's name as the accessible words, and the row's index for the one
 * dispatch below.
 *
 * @param {string} act
 * @param {number} index
 * @param {string} name
 * @param {HTMLTemplateElement | null} icon
 * @returns {HTMLButtonElement}
 */
function markActButton(act, index, name, icon) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `marks-act marks-${act}`;
  button.setAttribute("data-act", act);
  button.setAttribute("data-row", String(index));
  button.title = name;
  button.setAttribute("aria-label", name);
  if (icon !== null) button.append(icon.content.cloneNode(true));
  return button;
}

/**
 * One quote as a row (D108): the quote as text - plain prose in the reading
 * face, not a control (Michał's revision: the whole quote as a button both
 * hid where the press would lead and stood in the way of the quotes ever
 * being reading text) - the document named under it, and the acts one step
 * aside in the reading list's own grid: the arrow that opens the document
 * at the mark, the speaker that reads the quote aloud, the copy, the note
 * and the trash. The
 * quote and the title came off somebody's page once, so both enter as
 * text; the mark's colour enters as an attribute the stylesheet matches by
 * value, a registry name from the checked list and never free text.
 *
 * @param {import("./marks-list.js").MarkRow} row
 * @param {number} index into `marksOnScreen`, which the press handlers read back
 * @param {boolean} withTitle the global page names each document; the scoped one already has
 */
function markRowElement(row, index, withTitle) {
  const item = document.createElement("li");
  item.className = "library-row marks-row";
  item.setAttribute("data-color", row.mark.color);

  const text = document.createElement("div");
  text.className = "library-text";

  const quote = document.createElement("div");
  quote.className = "marks-quote";
  // The quote's newlines are the block breaks `quoteOf` wrote at every
  // boundary; each part becomes a paragraph of its own, so a spanning
  // quote reads as paragraphs - and the scan keeps its everywhere-else
  // rule here too: a phrase never matches across a block break.
  for (const piece of row.mark.text.split("\n")) {
    const paragraph = document.createElement("p");
    paragraph.textContent = piece;
    quote.append(paragraph);
  }

  const detail = document.createElement("span");
  detail.className = "library-item-detail";
  const when = row.mark.createdAt > 0 ? new Date(row.mark.createdAt).toLocaleDateString() : "";
  // The chapter, where the book has chapters - never the stretch of the book
  // the quote is stored under, which is said nowhere (D270).
  detail.textContent = [withTitle ? row.title : "", row.chapter ?? "", when]
    .filter((piece) => piece.length > 0)
    .join(DETAIL_JOIN);
  text.append(quote);
  // The reader's own words under the document's (D118): under, because the
  // quote is what the note is about. textContent with `pre-wrap` in the
  // stylesheet - the note's line breaks are its only structure.
  if (row.mark.note !== undefined) {
    const note = document.createElement("p");
    note.className = "marks-note";
    note.textContent = row.mark.note;
    text.append(note);
  }
  text.append(detail);
  // A quote whose document is gone says so under its detail line - it came
  // back from the copy, and it has nowhere to open until the same address
  // is saved again (`marks-backup.js`). The document-wide deletion (D150)
  // stands in that very sentence, where the document is named and counted:
  // a quiet text act, because "all" is a scope only words can carry - and
  // only where there is more than the one quote the row's own trash takes.
  if (row.missing) {
    const missing = document.createElement("p");
    missing.className = "marks-missing";
    missing.textContent = t("reader_marks_missing_doc");
    if (row.count > 1) {
      const all = document.createElement("button");
      all.type = "button";
      all.className = "marks-delete-all";
      all.setAttribute("data-act", "delete-all");
      all.setAttribute("data-row", String(index));
      all.setAttribute("data-title", row.title);
      // Its own words kept aside, for the way back from "Sure?".
      const label = plural(row.count, "reader_marks_delete_all");
      all.setAttribute("data-label", label);
      all.textContent = label;
      missing.append(" ", all);
    }
    text.append(missing);
  }

  const acts = document.createElement("span");
  acts.className = "marks-row-acts";
  if (!row.missing) {
    acts.append(markActButton("open", index, t("reader_marks_open", row.title), marksOpenIcon));
  } else if (row.kind === "article" && webAddress(row.docId)) {
    // Where the arrow would stand: the original page, the one door a quote
    // whose document is gone still has (D150) - exactly what the note under
    // it asks for. A real link, so the browser's own gestures (a middle
    // click, "copy link") work and no permission is asked; opening it does
    // not save the page by itself - the toolbar button does that, and the
    // first save adopts the quotes (`articles.js`).
    acts.append(markOriginalLink(row.docId));
  }
  // No speaker on an engine that cannot speak - the voice rows' own rule.
  if (canSpeak()) {
    const speaker = markActButton("speak", index, t("reader_listen"), marksSpeakIcon);
    // Rebuilt rows wear the voice's standing again (D287): the sounding one
    // keeps its button, every other rests.
    if (soundingMark === markRowKey(row)) {
      soundingButton = speaker;
      reflectSpeech(speaker, speechPhase());
    } else {
      reflectSpeech(speaker, "idle");
    }
    acts.append(speaker);
  }
  acts.append(markActButton("copy", index, t("marker_copy"), marksCopyIcons));
  acts.append(
    markActButton(
      "note",
      index,
      row.mark.note === undefined ? t("marker_note_add") : t("marker_note_edit"),
      marksNoteIcon,
    ),
  );
  // The row's own trash, last, after everything that keeps the quote. D150
  // gave it to the orphan rows alone - a quote with a document is taken out
  // in the document, over the mark itself, where what goes is in sight - and
  // D151 to every row: a mark the guard refused to paint has no wash there
  // to tap, and this row is its one way down (Michał's remark after T625).
  // Armed like the list's Delete: the first press asks, the second answers,
  // on the same spot.
  const trash = markActButton("delete", index, t("marker_delete"), marksDeleteIcon);
  trash.setAttribute("data-title", row.title);
  acts.append(trash);

  item.append(text, acts);
  return item;
}

/**
 * The orphan row's door to its page (D150): an anchor dressed as the acts'
 * quiet icon button, so it stands in the column where the arrow would.
 *
 * @param {string} url
 * @returns {HTMLAnchorElement}
 */
function markOriginalLink(url) {
  const link = document.createElement("a");
  link.className = "marks-act marks-original";
  link.href = url;
  link.target = "_blank";
  link.rel = "noreferrer noopener";
  link.title = t("reader_open_original");
  link.setAttribute("aria-label", t("reader_open_original"));
  if (marksOriginalIcon !== null) link.append(marksOriginalIcon.content.cloneNode(true));
  return link;
}

/**
 * A quote pressed: its document opens at the mark itself, with the step
 * written into history exactly as a list row writes it (D102) - Back lands
 * on this page again, filter and all. A document that left the database
 * between the render and the press takes the fresh entry back out, and the
 * re-entered page reads the loss.
 *
 * @param {import("./marks-list.js").MarkRow} row
 */
async function openMarkRow(row) {
  hideNotice();
  history.pushState(docState(row.kind, row.docId), "");
  // The quote rides along for a mark the paint heals on the way (D169): its
  // anchor moves, its words do not.
  const target = { segmentIndex: row.mark.segmentIndex, start: row.mark.start, text: row.mark.text };
  if (row.kind === "book") await openBook(row.docId, row.mark.segmentIndex, target);
  else await openSaved(row.docId, target);
  if (shown === null) {
    history.back();
    return;
  }
  // The way back in the bar leads to the quotes now, and its words follow.
  setBackDoor(t("reader_marks_back"), t("reader_marks_title"));
}

/**
 * The confirmed press on a quote whose document is gone (D150): this one
 * quote, or every quote of its document, out of the marks store. The store
 * is read fresh rather than trusted from the screen - another tab may have
 * moved it - and matched by position, the row's own key, because the
 * objects on screen are not the store's. With the write the copy is rebuilt
 * (`putMarks`), so a document whose last quote goes leaves the copy too,
 * title and all: nothing is left to come back. The page redraws from the
 * database, and focus lands on the next trash the way the list's Delete
 * hands it on - or on the filter when none is left.
 *
 * @param {HTMLButtonElement} button the armed act that was pressed
 * @param {import("./marks-list.js").MarkRow} row
 * @param {boolean} whole every quote of the document rather than this one
 */
async function deleteMarkRow(button, row, whole) {
  const trashes = () =>
    marksRowsList === null
      ? []
      : [...marksRowsList.querySelectorAll("button[data-act='delete']")];
  const at = Math.max(0, trashes().indexOf(button));

  try {
    const standing = await getMarks(row.docId);
    const kept = whole ? [] : standing.filter((one) => compareMarks(one, row.mark) !== 0);
    if (kept.length !== standing.length || whole) await putMarks(row.docId, kept, Date.now());
  } catch {
    showNotice(t("reader_list_write_failed"));
  }
  await refreshMarks();

  const successor = trashes()[Math.min(at, trashes().length - 1)];
  if (successor instanceof HTMLButtonElement) successor.focus();
  else marksFilter?.focus();
}

/**
 * A row's copy: the quote onto the clipboard, the button a check for a
 * breath - the mark toolbar's own feedback, repeated per row. A refresh may
 * replace the rows before the breath is over; the detached button takes the
 * reset without anybody watching, which costs nothing.
 *
 * @param {HTMLButtonElement} button
 * @param {import("./marks-list.js").MarkRow} row
 */
async function copyMarkRow(button, row) {
  try {
    await navigator.clipboard.writeText(row.mark.text);
  } catch {
    // The clipboard refusing has no state to show: the button simply does
    // not claim a copy it did not make.
    return;
  }
  button.setAttribute("data-copied", "");
  button.title = t("marker_copied");
  button.setAttribute("aria-label", t("marker_copied"));
  setTimeout(() => {
    button.removeAttribute("data-copied");
    button.title = t("marker_copy");
    button.setAttribute("aria-label", t("marker_copy"));
  }, 1500);
}

/**
 * The mark's own name across renders, for the speaker's toggle: the same
 * fields the open press carries, joined - a page turn or a refresh replaces
 * the row objects, and the quote still sounding must answer to its button.
 *
 * @param {import("./marks-list.js").MarkRow} row
 * @returns {string}
 */
function markRowKey(row) {
  const { mark } = row;
  return `${row.docId}\n${mark.segmentIndex}:${mark.start.block}:${mark.start.offset}`;
}

/**
 * A row's speaker: the quote out loud, the saved-phrases page's own manner -
 * pressing the sounding row again stops it, any other row simply speaks.
 * The language is the document's where it declared one (a book's meta);
 * an article's meta holds none, and the pair's source language stands in -
 * the assumption the whole extension already makes about what is being read.
 *
 * @param {import("./marks-list.js").MarkRow} row
 * @param {HTMLButtonElement} speaker the row's speaker, painted with the voice's standing
 */
async function speakMarkRow(row, speaker) {
  const key = markRowKey(row);
  // A press while the voice is being prepared is refused (D287): the button
  // says so, and a stop there would cancel exactly that wait.
  const phase = speechPhase();
  if (phase === "pending") return;
  if (phase === "speaking" && speechOwner() === soundingButton && soundingMark === key) {
    stopTts();
    return;
  }
  // The row spoken until now rests at once; the watch above paints this one.
  if (soundingButton !== null && soundingButton !== speaker) reflectSpeech(soundingButton, "idle");
  soundingMark = key;
  soundingButton = speaker;
  // The row's own language first; with none and no pair, the empty tag reads
  // in the device's default offline voice - `speechLang`'s manner.
  const lang = row.lang ?? settings.sourceLang ?? "";
  const spoke = await speak(
    row.mark.text,
    lang,
    settings.ttsVoices[primaryLanguage(lang)],
    settings.ttsRate / 100,
    speaker,
  );
  // Refused for want of an offline voice (D155): the row's speaker has no bar
  // of its own to say so, so the page's notice line does.
  if (!spoke) showNotice(t("speech_no_offline_voice"));
}

/**
 * The row speech stood down - leaving the highlights page takes the voice
 * with it, exactly as leaving an article takes the read-aloud: a quote
 * nobody can see is the extension talking to itself.
 */
function stopMarkSpeech() {
  if (soundingMark === null) return;
  soundingMark = null;
  stopTts();
}

/**
 * A Delete button asking its question, and taking it back - the rows' Delete
 * and the article's own share the one rule. Arming is only ever one button
 * deep: arming one disarms the other, and a press, a focus or an Escape
 * anywhere else stands the armed one down - deliberately no timer, because a
 * button that changes back by itself under a slow finger is how the wrong
 * article gets deleted.
 */

/**
 * The title a Delete would take with it: the article's own for the button
 * under the article and the menu's row, a quote row's document for a quote
 * row's.
 *
 * @param {HTMLElement} button
 * @returns {string}
 */
function deleteTitle(button) {
  if (button === removeEndButton || button === navDelete) {
    return titleElement?.textContent ?? "";
  }
  // A quote row's acts carry their document's title themselves (D150): the
  // row names it in a detail line, not in a button of its own.
  return button.getAttribute("data-title") ?? "";
}

function armedDelete() {
  const armed = document.querySelector("button[data-armed]");
  return armed instanceof HTMLButtonElement ? armed : null;
}

function disarmDelete() {
  const armed = armedDelete();
  if (armed === null) return;
  armed.removeAttribute("data-armed");
  // A quote row's two acts (D150) stand down to what they were: the trash to
  // its glyph, the document-wide act to its own counted words.
  const act = armed.getAttribute("data-act");
  if (act === "delete") {
    armed.replaceChildren();
    if (marksDeleteIcon !== null) armed.append(marksDeleteIcon.content.cloneNode(true));
    armed.title = t("marker_delete");
    armed.setAttribute("aria-label", t("marker_delete"));
    return;
  }
  // The notice's act (D151) stands down the same road: its own words are
  // in `data-label` too.
  if (act === "delete-all" || act === "remove-mark") {
    const label = armed.getAttribute("data-label") ?? "";
    armed.style.removeProperty("min-width");
    armed.textContent = label;
    armed.setAttribute("aria-label", label);
    return;
  }
  // The menu's row (D272) stands down to its own words, which say what is
  // deleted from where - among the menu's rows a bare verb would not - and
  // are its accessible name as they stand.
  if (armed === navDelete) {
    armed.textContent = t("reader_menu_delete");
    armed.removeAttribute("aria-label");
    return;
  }
  // The selection's Delete (D313) stands down to its counted word, in the
  // width it had before it asked.
  if (armed === libraryPickDelete) {
    armed.style.removeProperty("min-width");
    armed.removeAttribute("aria-label");
    armed.textContent = t("reader_pick_delete", picked.size.toLocaleString());
    return;
  }
  // Every other Delete stands down to the same pair of words - the bare verb
  // to see, the act with its title to hear; only the held width was the
  // article buttons' own.
  if (armed === removeEndButton) armed.style.removeProperty("min-width");
  armed.textContent = t("action_delete");
  armed.setAttribute("aria-label", t("reader_delete_aria", deleteTitle(armed)));
}

/**
 * @param {HTMLButtonElement} button
 */
function armDelete(button) {
  disarmDelete();
  button.setAttribute("data-armed", "");
  button.textContent = t("reader_delete_confirm");
  button.setAttribute("aria-label", t("reader_delete_confirm_aria", deleteTitle(button)));
}

/**
 * The export: inside the selection (D152) the ticked articles as the list's
 * own file - a file to hand somebody; otherwise the backup of everything
 * (D213): the whole list with its highlights and reading positions (and
 * its pictures when the box is ticked), every saved phrase of every pair
 * with its sentence and counts, every document's highlights - books' too -
 * the settings, and the books themselves when their box is ticked (D218),
 * in one archive. Fresh from the databases rather than from the rows on
 * screen, because the screen shows one segment and a backup is
 * everything. Packed as a stream, each article's pictures and each book
 * read when its turn comes. Downloading is a blob and an anchor; no
 * permission asks for less.
 *
 * The press is answered at once (`setExportBusy`): the button says it is
 * exporting and takes no second press, and the bar under it moves as the
 * stream writes (`backupStream`) - the file of a large library takes a
 * minute or more on a slow device.
 */
async function exportList() {
  if (exportBusy !== null) return;
  setExportBusy("backup");
  exportStatus("");
  try {
    // The press is answered before the first read: the button and the bar
    // are painted, then the databases are read whole.
    await nextPaint();
    if (picking) {
      await exportSelection();
      return;
    }
    const [articles, marks, positions, phrases, docs, config, shelf, removed, removedPhrases] = await Promise.all([
      allArticles(),
      allMarks(),
      allPositions(),
      allPhrases(),
      marksDocs(() => true),
      readConfig(),
      listBooks(),
      listRemoved(),
      listRemovedPhrases(),
    ]);
    const withPictures = exportPictures !== null && !exportPicturesRow?.hidden && exportPictures.checked;
    // The books only when their box says so (D218): unticked, the backup
    // is the light file it was, and a book's backup is its .epub.
    const withBooks = exportBooks !== null && !exportBooksRow?.hidden && exportBooks.checked;
    const books = withBooks ? shelf : [];
    const archive = await packArchive(
      backupStream({
        app: webext().runtime.getManifest().version,
        now: Date.now(),
        articles,
        marks,
        pictures: withPictures,
        positions,
        phrases,
        highlights: docs.map(copyDocOf),
        settings: config,
        books,
        // Every book, ticked into the file or not (D311): the archive says
        // where the reader stopped in each.
        shelf,
        // What was deleted here within the last twelve months (D359).
        removed: keptRemovals([...removed, ...removedPhrases], Date.now()),
      }),
    );
    // Named for the day it is written on, and for this device when the
    // settings name it (D310): the file travels between a reader's devices
    // and stands in a folder beside the ones before it.
    const filename = backupFilename(Date.now(), config.deviceName);
    const size = downloadFile(archive, filename, "application/zip");
    // What the file holds, said where the press was (D153): each count in
    // its own words and the settings as a word - a download is a quiet
    // thing, and this one is the whole of somebody's reading. The books
    // only when they went in: "0 books" would say the file leaves them
    // out, which the list's own point says already.
    const highlights = docs.reduce((sum, doc) => sum + doc.marks.length, 0);
    // The stamp under the button (D288): the moment the file was handed to
    // the browser and how much the device held - the shelf whole, whatever
    // the books' box said. Not from a private window: its database is the
    // session's (PRIVACY), and a file of that must not stand as the last
    // backup of everything.
    if (!inPrivateContext()) {
      await writeExportStamp(
        stampOf(Date.now(), { phrases: phrases.length, articles: articles.length, books: shelf.length, highlights }),
      );
    }
    void refreshBackupLine();
    const parts = [
      plural(articles.length, "reader_backup_articles"),
      ...(withBooks ? [plural(books.length, "reader_backup_books")] : []),
      plural(phrases.length, "phrases"),
      plural(highlights, "reader_backup_highlights"),
      t("reader_backup_settings_word"),
    ];
    exportStatus(t("reader_backup_done", [filename, fileSize(size), parts.join(", ")]));
  } catch {
    exportStatus(describeError(ErrorCode.INTERNAL), "error");
  } finally {
    setExportBusy(null);
  }
}

/**
 * The entries of the backup, one at a time (D218, D222): the manifest and
 * the light parts first, as `backupEntries` writes them; then, when the
 * box says so, each article's pictures - its rows read from the store
 * only when its turn comes, in the file's order, so that a library of
 * pictures never stands in memory whole beside its own archive - and
 * `articles.json` after them, carrying their names; then every book
 * asked for - its text read the same way, its pictures after it - and
 * the books' index last, once every book's pictures have entries to be
 * referred to. The order inside the archive is nobody's concern: an
 * import reads entries by name. A book whose text is not all there is
 * left out - a row over parts that are not there would be a book nobody
 * could open.
 *
 * The stream is also what moves the bar under the buttons: the work is
 * counted off the input before the first entry (`exportUnits`), and each
 * stage steps once the archive has taken its entries - the generator is
 * resumed after an entry is packed, so a step counts work done. The
 * vocabulary and the articles are one entry each, and their lines say a
 * count; the pictures step per article as its rows are read, by the row's
 * account, so the line ends on the total it began with; the books name
 * the one being written. A stage's line is painted before its long
 * stretch begins (`nextPaint`).
 *
 * @param {import("../lib/store/backup-file.js").BackupInput & {
 *   books: import("../lib/store/book.js").BookMeta[],
 * }} input
 * @returns {AsyncGenerator<import("../lib/store/articles-archive.js").ArchiveEntry>}
 */
async function* backupStream(input) {
  const units = exportUnits({
    phrases: input.selection === true ? 0 : input.phrases.length,
    pictures: input.pictures ? promisedPictures(input.articles) : 0,
    articles: input.articles.length,
    books: input.books.map((book) => ({ parts: book.segmentCount, pictures: book.pictures?.count ?? 0 })),
  });
  const meter = progressMeter(units.total, paintExportProgress);
  if (units.phrases > 0) {
    meter.stage(() => t("reader_import_progress_phrases", [input.phrases.length.toLocaleString()]), units.phrases);
    await nextPaint();
  }
  yield* backupEntries(input);
  if (units.phrases > 0) meter.step(units.phrases);
  const articles = fileOrder(input.articles);
  /** @type {Map<string, import("../lib/store/articles-archive.js").PictureRef[]>} */
  const refs = new Map();
  if (input.pictures) {
    let seen = 0;
    if (units.pictures > 0) {
      meter.stage(
        () => t("reader_import_progress_pictures", [seen.toLocaleString(), units.pictures.toLocaleString()]),
        units.pictures,
      );
      await nextPaint();
    }
    for (const [at, article] of articles.entries()) {
      // Only the articles whose row says there are any: the row is the
      // account, and the rows come back from the copy where the database
      // has lost them.
      if (article.pictures === undefined) continue;
      const kept = pictureEntries(at, await getPictures(article.url));
      // Counted once read, which is the slow half - they are stored, not
      // deflated - and by the row's account, so that a picture the
      // database no longer gives is stepped over.
      if (units.pictures > 0) {
        seen += article.pictures.count;
        meter.step(article.pictures.count);
      }
      if (kept.refs.length === 0) continue;
      yield* kept.entries;
      refs.set(article.url, kept.refs);
    }
  }
  if (units.articles > 0) {
    meter.stage(() => t("reader_export_progress_articles", [articles.length.toLocaleString()]), units.articles);
    await nextPaint();
  }
  yield articlesEntry(articles, input.marks, input.positions, refs);
  if (units.articles > 0) meter.step(units.articles);
  if (input.books.length === 0) return;
  /** @type {Parameters<typeof toBooksIndex>[0]} */
  const index = [];
  let turn = 0;
  meter.stage(
    () => t("reader_import_progress_books", [turn.toLocaleString(), input.books.length.toLocaleString()]),
    units.books,
  );
  for (const book of input.books) {
    // The line names the book before its text is read: the read and the
    // entry's deflating are one long stretch without a frame.
    turn += 1;
    meter.refresh();
    await nextPaint();
    const promised = book.pictures?.count ?? 0;
    const segments = await allBookSegments(book);
    if (segments === null) {
      meter.step(book.segmentCount + promised);
      continue;
    }
    const at = index.length;
    yield { name: bookTextEntryName(book.id), data: new TextEncoder().encode(toBookText(book.id, segments)), deflate: true };
    meter.step(book.segmentCount);
    /** @type {import("../lib/store/articles-archive.js").PictureRef[]} */
    const refs = [];
    for (const picture of await allBookPictures(book)) {
      const file = bookPictureEntryName(at, picture);
      yield { name: file, data: new Uint8Array(picture.data), deflate: false };
      refs.push({
        index: picture.index,
        file,
        src: picture.src,
        mime: picture.mime,
        width: picture.width,
        height: picture.height,
      });
    }
    meter.step(promised);
    const position = input.positions.get(book.id);
    index.push({ meta: book, ...(position === undefined ? {} : { position }), pictures: refs });
  }
  yield { name: BOOKS_ENTRY, data: new TextEncoder().encode(toBooksIndex(index)), deflate: true };
}

/**
 * The ticked documents as a file to hand somebody (D152) - since D218 the
 * backup's own format cut to the selection: the ticked articles with
 * their highlights and reading positions (and their pictures when the box
 * is ticked), the ticked books whole - text, pictures, position - and
 * the highlights of both; neither the vocabulary nor the settings, which
 * are nobody's to hand on. Written by the same stream, read back by the
 * same import, under a name that says what it is. A row torn or gone
 * since its tick is left out, the reading `getArticle` gives one. The
 * export says what it wrote (D153) in the section's own line.
 */
async function exportSelection() {
  const [shelf, marks, positions, docs] = await Promise.all([
    listBooks(),
    allMarks(),
    allPositions(),
    marksDocs((docId) => picked.has(docId)),
  ]);
  const books = shelf.filter((book) => picked.has(book.id));
  const ids = new Set(shelf.map((book) => book.id));
  const read = await Promise.all([...picked].filter((url) => !ids.has(url)).map((url) => getArticle(url)));
  const articles = read.filter((article) => article !== null);
  if (articles.length === 0 && books.length === 0) return;
  const withPictures = exportPictures !== null && !exportPicturesRow?.hidden && exportPictures.checked;
  const archive = await packArchive(
    backupStream({
      app: webext().runtime.getManifest().version,
      now: Date.now(),
      articles,
      marks,
      pictures: withPictures,
      positions,
      phrases: [],
      highlights: docs.map(copyDocOf),
      settings: null,
      books,
      selection: true,
    }),
  );
  const size = downloadFile(archive, SELECTION_FILENAME, "application/zip");
  exportStatus(plural(articles.length + books.length, "reader_export_done", [SELECTION_FILENAME, fileSize(size)]));
}

/**
 * The selection's documents each as a file of its own (D229): the ticked
 * articles and books written one by one as the format's file - a book
 * file or a text page - and each handed to the browser as a download; the
 * line under the buttons counts what was written and what could not be
 * (a book whose text is torn, a row gone since its tick). One at a time
 * on purpose: a document's whole text and pictures stand in memory while
 * its file is written, the bargain every export here keeps. Which kind a
 * ticked key is - an article's address or a book's id - the shelf says.
 *
 * The pressed button says it is exporting and the bar under the buttons
 * moves (`setExportBusy`): the line says which of the ticked documents is
 * being written, and the bar goes on inside a long one by the fraction its
 * writing reports - a document that could not be written gives the bar its
 * whole share, so the ones after it start where they were planned to. The
 * bar's unit is a hundredth of a document, the whole percent a document's
 * writing reports in: whole numbers add up to the whole, fractions do not.
 *
 * @param {import("./export-doc.js").ExportFormat} format
 */
async function exportPickedDocuments(format) {
  if (documentExport || exportBusy !== null || picked.size === 0) return;
  documentExport = true;
  setExportBusy(format);
  exportStatus("");
  let exported = 0;
  let failed = 0;
  let bytes = 0;
  try {
    // Answered before the first read, the backup's way (`exportList`).
    await nextPaint();
    const shelf = await listBooks();
    const ids = new Set(shelf.map((book) => book.id));
    const keys = [...picked];
    const meter = progressMeter(keys.length * 100, paintExportProgress);
    let turn = 0;
    meter.stage(
      () => t("reader_export_progress_documents", [turn.toLocaleString(), keys.length.toLocaleString()]),
      keys.length * 100,
    );
    for (const key of keys) {
      // The line names the document before it is read.
      turn += 1;
      meter.refresh();
      await nextPaint();
      let within = 0;
      try {
        const file = await exportDocument(ids.has(key) ? "book" : "article", key, format, (fraction) => {
          const percent = Math.round(fraction * 100);
          meter.step(percent - within);
          within = percent;
        });
        if (file === null) {
          failed += 1;
        } else {
          bytes += downloadFile(file.content, file.filename, file.type);
          exported += 1;
        }
      } catch {
        failed += 1;
      }
      meter.step(100 - within);
    }
  } finally {
    documentExport = false;
    setExportBusy(null);
  }
  if (exported === 0) {
    exportStatus(t("reader_export_doc_failed"), "error");
    return;
  }
  const sentences = [plural(exported, "reader_export_files_done", [fileSize(bytes)])];
  if (failed > 0) sentences.push(plural(failed, "reader_export_files_failed"));
  exportStatus(sentences.join(" "));
}

/**
 * One document of the highlights as the lists know it - its kind and key,
 * its title, a book's author, the day it entered - and its marks: the input
 * of both files the page writes, cut to the documents `wanted` says yes to:
 * one, when the page asking is scoped (D108); everybody's otherwise. The
 * quotes are already in the marks' own rows, so no document's content is
 * ever opened for this. A book in the library also carries the title it
 * came with (D307, `identityTitle`): the backup names it by that, the notes
 * file by the title it wears.
 *
 * @typedef {{
 *   docId: string,
 *   kind: "article" | "book",
 *   title: string,
 *   identity?: string,
 *   author: string | null,
 *   at: number,
 *   note?: string,
 *   noteAt?: number,
 *   marks: import("../lib/reader/marks.js").Mark[],
 * }} MarksDoc
 */

/**
 * Every document with a mark or a note (D282), for the files - a document
 * with only a note has an empty list and is still written.
 *
 * @param {(docId: string) => boolean} wanted
 * @returns {Promise<MarksDoc[]>}
 */
async function marksDocs(wanted) {
  const [metas, books, { marks, notes, noteMoments }, backup] = await Promise.all([
    listArticles(),
    listBooks(),
    allMarksRows(),
    readMarksBackup(),
  ]);
  /**
   * @param {string} docId
   * @returns {{ note?: string, noteAt?: number, marks: import("../lib/reader/marks.js").Mark[] } | null}
   */
  const wordsOf = (docId) => {
    const kept = marks.get(docId);
    const note = notes.get(docId);
    // The moment a note was last changed (D358) goes with the document,
    // also when the note is gone and no mark stands: the backup then says
    // "the note was taken off then", and the notes file leaves it out.
    const noteAt = noteMoments.get(docId);
    if ((kept === undefined && note === undefined && noteAt === undefined) || !wanted(docId)) return null;
    return {
      ...(note === undefined ? {} : { note }),
      ...(noteAt === undefined ? {} : { noteAt }),
      marks: kept ?? [],
    };
  };

  /** @type {MarksDoc[]} */
  const docs = [];
  for (const meta of metas) {
    const words = wordsOf(meta.url);
    if (words !== null) {
      docs.push({
        docId: meta.url,
        kind: "article",
        title: meta.title,
        author: null,
        at: meta.savedAt,
        ...words,
      });
    }
  }
  for (const book of books) {
    const words = wordsOf(book.id);
    if (words !== null) {
      docs.push({
        docId: book.id,
        kind: "book",
        title: book.title,
        identity: identityTitle(book),
        author: book.author,
        at: book.addedAt,
        ...words,
      });
    }
  }
  // The quotes whose documents are gone, under the titles the copy kept
  // (`marks-backup.js`): the files are the one place they can still be taken
  // from whole, and a quote is no less the reader's for having lost its page.
  const named = new Set([...metas.map((meta) => meta.url), ...books.map((book) => book.id)]);
  for (const [docId, remembered] of keptTitles(backup)) {
    if (named.has(docId)) continue;
    const words = wordsOf(docId);
    if (words === null) continue;
    docs.push({ docId, kind: remembered.kind, title: remembered.title, author: null, at: 0, ...words });
  }
  return docs;
}

/**
 * A document as the notes file wants it: its source is an article's address
 * or a book's author, whichever it has.
 *
 * @param {MarksDoc} doc
 * @returns {import("../lib/store/marks-file.js").MarkedDoc}
 */
function notesDocOf(doc) {
  return {
    title: doc.title,
    source: doc.kind === "article" ? doc.docId : doc.author,
    at: doc.at,
    ...(doc.note === undefined ? {} : { note: doc.note }),
    marks: doc.marks,
  };
}

/**
 * A document as the backup wants it (D168): what it is found by again - an
 * article's address, which is its key, a book's title and author: the title
 * it came with, where the reader renamed it (D307).
 *
 * @param {MarksDoc} doc
 * @returns {import("../lib/store/marks-copy.js").CopyDoc}
 */
function copyDocOf(doc) {
  const note = {
    ...(doc.note === undefined ? {} : { note: doc.note }),
    ...(doc.noteAt === undefined ? {} : { noteAt: doc.noteAt }),
  };
  return doc.kind === "article"
    ? { kind: "article", url: doc.docId, title: doc.title, ...note, marks: doc.marks }
    : { kind: "book", title: doc.identity ?? doc.title, author: doc.author, ...note, marks: doc.marks };
}

/**
 * The highlights as one Markdown page (D106), from the highlights page alone
 * since D152 (it stood in the list's transfer section too, a third button
 * there; the quotes' own page is where the act belongs - Michał's call): the
 * button under the rows writes the file, cut to the page's scope (D108), and
 * the link over the rows leads to the button. What was written, or why it
 * could not be, is said in the line under the button (D153).
 */
async function exportMarksPage() {
  try {
    const scope = marksShown === null ? null : marksShown.scope;
    // The notes file holds words: a document left with nothing but the
    // moment its note was taken off (D358) is the backup's to carry.
    const docs = (await marksDocs((docId) => scope === null || docId === scope)).filter(
      (doc) => doc.marks.length > 0 || doc.note !== undefined,
    );
    if (docs.length === 0) return;
    const size = downloadFile(toMarksFile(docs.map(notesDocOf)), MARKS_FILENAME, "text/markdown");
    marksNotesStatus(
      plural(docs.length, "reader_export_marks_done", [MARKS_FILENAME, fileSize(size)]),
    );
  } catch {
    marksNotesStatus(describeError(ErrorCode.INTERNAL), "error");
  }
}

/**
 * The file's book documents laid against the books the library holds
 * (D223), one document per copy: a copy this import did not just write is
 * read back from the database, part by part, and the document's marks are
 * set where their words stand in it - so a highlight made in the book as
 * it was cut on another day, or on another device, is found where its
 * words are and not where its numbers were. Every article document, and a
 * book the library does not hold, goes through as it is: the plan names
 * the missing. What could not be placed - a quote found nowhere in the
 * book, or twice - is written all the same, as it was, and counted for the
 * report: it stands on the highlights page, unpainted in the book, the
 * guard's bargain (D169).
 *
 * @param {import("../lib/store/marks-copy.js").CopyDoc[]} documents
 * @param {BookMeta[]} books the library's books as they stand at the press
 * @param {Set<string>} written the ids of the books this import wrote from
 *   the same file - their parts are the file's own, so the anchors fit
 * @returns {Promise<{
 *   documents: import("../lib/store/marks-copy.js").CopyDoc[],
 *   healed: number,
 *   unplaced: { title: string, count: number }[],
 * }>}
 */
async function layBookMarks(documents, books, written) {
  /** @type {import("../lib/store/marks-copy.js").CopyDoc[]} */
  const laid = [];
  let healed = 0;
  /** @type {{ title: string, count: number }[]} */
  const unplaced = [];
  for (const doc of documents) {
    if (doc.kind !== "book") {
      laid.push(doc);
      continue;
    }
    const copies = booksOf(doc, books);
    if (copies.length === 0) {
      laid.push(doc);
      continue;
    }
    for (const book of copies) {
      if (written.has(book.id)) {
        laid.push({ ...doc, docId: book.id });
        continue;
      }
      const placed = await placeBookMarks(book, doc.marks);
      healed += placed.healed;
      if (placed.lost > 0) unplaced.push({ title: book.title, count: placed.lost });
      laid.push({ ...doc, docId: book.id, marks: placed.marks });
    }
  }
  return { documents: laid, healed, unplaced };
}

/**
 * One document's marks against one book (D223): the parts the marks name
 * are read first and alone - a file written against this very cut costs
 * the parts it marks and nothing more - and only when an anchor does not
 * read its quote is the whole book read, part by part, for `reanchorMarks`
 * to lay every mark where its words stand.
 *
 * @param {BookMeta} book
 * @param {import("../lib/reader/marks.js").Mark[]} marks
 * @returns {Promise<{ marks: import("../lib/reader/marks.js").Mark[], healed: number, lost: number }>}
 */
async function placeBookMarks(book, marks) {
  /** @type {Map<number, string[] | null>} */
  const parts = new Map();
  /** @param {number} index */
  const proseAt = async (index) => {
    let prose = parts.get(index);
    if (prose === undefined) {
      prose = await bookPartProse(book.id, index);
      parts.set(index, prose);
    }
    return prose;
  };
  let fit = true;
  for (const mark of marks) {
    const prose = await proseAt(mark.segmentIndex);
    if (prose === null || !fitsProse(prose, mark)) {
      fit = false;
      break;
    }
  }
  if (fit) return { marks, healed: 0, lost: 0 };
  /** @type {string[][]} */
  const whole = [];
  for (let index = 0; index < book.segmentCount; index += 1) whole.push((await proseAt(index)) ?? []);
  return reanchorMarks(whole, marks);
}

/**
 * One part's prose as the marks count it, without the screen: the stored
 * blocks parsed inert and walked by `storedBlockText` - the search's own
 * reading of a stored block, one arithmetic with the paint's `blockProse`
 * (a stored block is one rebuilt block, and the render's second pass
 * through the allowed list moves none, which is what the search's landing
 * stands on too). Null for a part that is not there.
 *
 * @param {string} bookId
 * @param {number} index
 * @returns {Promise<string[] | null>}
 */
async function bookPartProse(bookId, index) {
  const segment = await getBookSegment(bookId, index);
  return segment === null ? null : segment.blocks.map(storedBlockText);
}

/**
 * The report's sentence about the marks no book could place (D223) - only
 * when there are any: their count and a sample of the books' titles. The
 * marks are written all the same and stand on the highlights page.
 *
 * @param {{ title: string, count: number }[]} unplaced
 * @returns {string[]}
 */
function unplacedNotes(unplaced) {
  const count = unplaced.reduce((sum, row) => sum + row.count, 0);
  if (count === 0) return [];
  return [plural(count, "reader_marks_import_unplaced", [titleSample(unplaced.map((row) => row.title))])];
}

/**
 * A sample of titles for a sentence: the first few and an ellipsis for the
 * rest - the count says how many there are, and a file of hundreds must
 * not become a paragraph.
 *
 * @param {string[]} titles
 * @returns {string}
 */
function titleSample(titles) {
  const shown = titles.slice(0, SAMPLE_TITLES);
  if (titles.length > SAMPLE_TITLES) shown.push("...");
  return shown.join(", ");
}

/**
 * What a file's import leaves out and why, as sentences: the documents the
 * reading list does not hold (a sample of their titles - the count says how
 * many there are, and a file of hundreds must not become a paragraph) -
 * the books apart from the articles, because what to do about them
 * differs: a book comes back from its .epub file, and its highlights are
 * not written anywhere until it does, so the sentence says to import the
 * file again after the book - then the marks standing here already, the
 * marks meeting one, the entries that were not marks. Under the offer's
 * rows - and alone, in the report line, when the file has nothing else to
 * say.
 *
 * @param {import("../lib/store/marks-copy.js").MarksImportPlan} plan
 * @param {number} invalid
 * @returns {string[]}
 */
function marksImportNotes(plan, invalid) {
  /** @type {string[]} */
  const sentences = [];
  /** @param {import("../lib/store/marks-copy.js").CopyDoc[]} docs */
  const sampleOf = (docs) => titleSample(docs.map((doc) => doc.title));
  const { books, articles } = missingByKind(plan.missing);
  if (books.length > 0) {
    sentences.push(plural(books.length, "reader_marks_import_books", [sampleOf(books)]));
  }
  if (articles.length > 0) {
    sentences.push(plural(articles.length, "reader_marks_import_missing", [sampleOf(articles)]));
  }
  if (plan.twins > 0) sentences.push(plural(plan.twins, "reader_marks_import_twins"));
  if (plan.overlapping > 0) sentences.push(plural(plan.overlapping, "reader_marks_import_overlap"));
  if (invalid > 0) sentences.push(plural(invalid, "reader_import_unreadable"));
  return sentences;
}

/**
 * Downloading is a blob and an anchor; no permission asks for less. The URL
 * has to outlive the click long enough for the download to take it - a
 * minute is comfortably that, and then the blob can go.
 *
 * @param {string | Uint8Array<ArrayBuffer> | Blob} content text, the bytes of a file, or the
 *   archive as the stream packed it (D218)
 * @param {string} filename
 * @param {string} type
 * @returns {number} the file's size in bytes, for the line that says what was written
 */
function downloadFile(content, filename, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return blob.size;
}

/**
 * @param {File} file
 */
async function offerImport(file) {
  try {
    const text = await file.text();
    // The highlights' old backup (D168) is a .json too: since D213 it is a
    // part of the backup of everything, and it is offered as one - its
    // marks laid against the library at the press, as an archive's are.
    if (isMarksCopy(text)) {
      await offerParts(file.name, {
        manifest: null,
        articles: null,
        vocabulary: null,
        highlights: fromMarksCopy(text),
        settings: null,
      });
      return;
    }
    const parsed = fromArticlesFile(text);
    offerParsed(file.name, parsed);
  } catch {
    pendingImport = null;
    renderImportOffer();
    transferStatus(describeError(ErrorCode.INTERNAL), "error");
  }
}

/**
 * The `.zip` backup (D145) offered the way the `.json` is: its
 * `articles.json` read and parsed, the pictures it names counted from the
 * directory - no picture entry is opened before the consent.
 *
 * @param {File} file
 * @param {Uint8Array} bytes the whole archive, read once
 * @param {import("./zip.js").ZipEntryInfo[]} entries its directory
 */
async function offerArchive(file, bytes, entries) {
  try {
    const read = await entryReader(bytes);
    const text = read(ARTICLES_ENTRY, Number.POSITIVE_INFINITY);
    const parsed = fromArchiveText(text === null ? "" : new TextDecoder().decode(text));
    const account = archiveAccount(parsed.refs, entries);
    offerParsed(
      file.name,
      parsed,
      account.count === 0 ? undefined : { bytes, refs: parsed.refs, account },
    );
  } catch {
    pendingImport = null;
    renderImportOffer();
    transferStatus(describeError(ErrorCode.INTERNAL), "error");
  }
}

/**
 * @param {string} name
 * @param {import("../lib/store/articles-file.js").ArticlesFile} parsed
 * @param {NonNullable<typeof pendingImport>["pictures"]} [pictures]
 */
function offerParsed(name, parsed, pictures) {
  closeImportOffer();
  if (parsed.articles.length === 0) {
    transferStatus(t("reader_import_nothing"), "error");
    return;
  }
  pendingImport = {
    name,
    articles: parsed.articles,
    invalid: parsed.invalid,
    ...(pictures === undefined ? {} : { pictures }),
  };
  transferStatus("");
  renderImportOffer();
}

/**
 * The moment of consent: what the file holds, before anything is written.
 * Titles came from somebody's page once, so they enter as text - the same
 * `textContent` rule as the rows above.
 */
function renderImportOffer() {
  if (importConfirm === null) return;
  // A list opened from the frame as it stood goes with it.
  offerLists.close();
  seatImportOffer(pendingBackup?.cloud !== undefined);
  if (importOld !== null) importOld.hidden = true;
  if (importSize !== null) importSize.hidden = true;
  if (importRun !== null) importRun.textContent = t("action_import");
  // The backup of everything's offer (D213) wears the same frame; the
  // list's own file shows none of its parts.
  if (pendingBackup !== null) {
    renderBackupOffer();
    return;
  }
  if (importParts !== null) importParts.hidden = true;
  if (importSettingsRow !== null) importSettingsRow.hidden = true;
  if (importReadingProgressRow !== null) importReadingProgressRow.hidden = true;
  importConfirm.hidden = pendingImport === null;
  if (pendingImport === null) return;

  if (importSummary !== null) {
    const sentences = [
      plural(pendingImport.articles.length, "reader_import_summary", [pendingImport.name]),
    ];
    // A `.zip` backup says what its pictures come to (D145) before the
    // press: the one number that decides whether the space is wanted.
    const pictures = pendingImport.pictures;
    if (pictures !== undefined) {
      sentences.push(
        plural(pictures.account.count, "reader_import_pictures", [megabytes(pictures.account.bytes)]),
      );
    }
    importSummary.textContent = sentences.join(" ");
  }

  // The sentence above counts every article of the file, so the list under
  // it is all of them too.
  importSample?.replaceChildren(
    ...offerLists.items(articleRows(pendingImport.articles), t("reader_import_list_in_file")),
  );
}

function closeImportOffer() {
  // A copy from the reader's server that gives way to a file: its download
  // is over, and nothing of it was written.
  pendingBackup?.cloud?.settle({ end: "gone" });
  pendingImport = null;
  pendingBackup = null;
  renderImportOffer();
}

/**
 * The frame, in the place of what asked for it: under the file buttons, or
 * under Send and Download on the copy's page (D365, D370) - one frame,
 * because it is one question with one set of rules, and never two of them
 * at once.
 *
 * @param {boolean} cloud
 */
function seatImportOffer(cloud) {
  const before = cloud ? document.getElementById("cloud-progress") : transferLine;
  if (importConfirm === null || before === null || importConfirm.nextElementSibling === before) return;
  before.before(importConfirm);
}

/**
 * What another device of the reader's sent, offered (D365): the backup's
 * parts, laid against this library by the backup's own offer. Answers when
 * the reader has decided and what they decided is done.
 *
 * @param {import("./cloud-contents.js").CloudState} copy
 * @param {import("./cloud-receive.js").Turn} turn
 * @returns {Promise<import("./cloud-receive.js").Ending>}
 */
function offerCloudCopy(copy, turn) {
  return new Promise((settle, fail) => {
    offerParts(copy.device, {
      manifest: copy.manifest,
      articles: copy.articles,
      vocabulary: copy.vocabulary,
      highlights: copy.highlights,
      settings: null,
      // No archive behind them: each book's text is a file on the server.
      books: { index: copy.books, bytes: new Uint8Array(), entries: [] },
      progress: copy.progress,
      removed: copy.removed,
      cloud: { copy, turn, settle },
    }).catch(fail);
  });
}

/**
 * What of a copy is new here, counted the way the press writes it with its
 * box ticked: what was deleted here is left out, and the highlights are
 * laid against the documents that will be here by then.
 *
 * @param {import("./cloud-contents.js").CloudState} copy
 * @param {import("./cloud-receive.js").Turn} turn
 * @param {{
 *   metas: import("../lib/store/articles.js").SavedMeta[],
 *   shelf: BookMeta[],
 *   removal: Awaited<ReturnType<typeof removalsOf>>,
 *   phraseRemoval: Awaited<ReturnType<typeof phraseRemovalsOf>>,
 * }} here
 * @returns {Promise<import("./cloud-receive.js").CloudNews>}
 */
async function cloudNews(copy, turn, { metas, shelf, removal, phraseRemoval }) {
  const now = Date.now();
  const articles = importPlan(metas.map((meta) => meta.url), copy.articles.articles).toAdd;
  const books = booksImportPlan(copy.books.books, { books: shelf }).toAdd;
  const all = comingDocuments(copy.named, turn.standing, articles, books);
  /** @param {{ id: string }} document */
  const comes = ({ id }) => removal === null || !removal.leftOut.has(removal.filedKeys.get(id) ?? "");
  const coming = all.whole.filter(comes);
  const phrases = phrasesToTake(
    (copy.vocabulary?.rows ?? []).filter((row) => phraseRemoval === null || !phraseRemoval.leftOut.has(phraseRemoval.rowKeys.get(row) ?? "")),
    await allPhrases(),
    true,
    now,
  );
  const highlights = (copy.highlights?.documents ?? []).map((doc) => ({
    ...doc,
    marks: doc.marks.filter((mark) => removal === null || !removal.leftOut.has(removal.markKeys.get(mark) ?? "")),
  }));
  const newBooks = coming.flatMap(({ filed }) => (filed.kind === "book" ? [filed.book.meta] : []));
  const newArticles = coming.flatMap(({ filed }) => (filed.kind === "article" ? [filed.article] : []));
  const laid = await layBookMarks(highlights, [...shelf, ...newBooks], new Set(newBooks.map((book) => book.id)));
  const plan = marksImportPlan(
    laid.documents,
    { articles: [...metas, ...newArticles], books: [...shelf, ...newBooks], ...(await allMarksRows()) },
    { newer: true, now },
  );
  /** @param {import("./cloud-receive.js").Coming[]} documents */
  const bytesOf = (documents) => documents.reduce((sum, { bytes }) => sum + bytes, 0);
  return {
    coming,
    missing: all.missing.filter(comes),
    phrases: phrases.added,
    counted: phrases.counted,
    highlights: plan.added,
    docNotes: plan.notes,
    updated: plan.updated,
    renoted: plan.renoted,
    bytes: { ticked: bytesOf(coming), all: bytesOf(all.whole) },
  };
}

/**
 * The deletions of a copy that brings nothing else, kept without a question
 * (D391). Such a copy has no frame and so no press to write them, and what
 * was deleted on that device came back from the older copy of a third one,
 * offered here as new.
 *
 * All of them are of things that are not here: the deletion of one that is
 * would be news, and a frame would ask about it. So nothing the reader has
 * changes - a code and a date are kept, as they are after a press.
 *
 * But for the ones that wait for a press (D407): kept, they would say that
 * what stands here was deleted.
 *
 * @param {Awaited<ReturnType<typeof removalsOf>>} removal
 * @param {Awaited<ReturnType<typeof phraseRemovalsOf>>} phraseRemoval
 * @param {ReadonlySet<string>} waiting by key
 */
async function keepDeletions(removal, phraseRemoval, waiting) {
  await recordRemoved((removal?.toRecord ?? []).filter(({ key }) => !waiting.has(key)));
  const phrases = (phraseRemoval?.toRecord ?? []).filter(({ key }) => !waiting.has(key));
  if (phrases.length === 0) return;
  // The vocabulary is the background's to write, its deletions with it (D361).
  const answer = asResult(
    await webext().runtime.sendMessage({ kind: Message.RESTORE_VOCABULARY, rows: [], newer: true, removed: phrases }),
  );
  if (!answer.ok) throw new Error(`The deletions of phrases were not kept: ${answer.code}`);
}

/**
 * The archive with a manifest (D213): every part read by its own reader
 * before the offer - no picture entry is opened before the consent, and
 * nothing is written. A file from a newer re/read is refused whole: the
 * parts this version knows might depend on ones it does not.
 *
 * @param {File} file
 * @param {Uint8Array} bytes the whole archive, read once
 * @param {import("./zip.js").ZipEntryInfo[]} entries its directory
 */
async function offerBackup(file, bytes, entries) {
  try {
    const read = await entryReader(bytes);
    /** @param {string} name */
    const textOf = (name) => {
      const data = read(name, Number.POSITIVE_INFINITY);
      return data === null ? null : new TextDecoder().decode(data);
    };
    const manifest = fromManifest(textOf(BACKUP_ENTRIES.manifest) ?? "");
    if (manifest !== null && isNewerBackup(manifest)) {
      closeImportOffer();
      transferStatus(t("reader_backup_newer", [manifest.app]), "error");
      return;
    }
    const articlesText = textOf(BACKUP_ENTRIES.articles);
    const articles = articlesText === null ? null : fromArchiveText(articlesText);
    const account = articles === null ? null : archiveAccount(articles.refs, entries);
    const vocabularyText = textOf(BACKUP_ENTRIES.vocabulary);
    const highlightsText = textOf(BACKUP_ENTRIES.highlights);
    const settingsText = textOf(BACKUP_ENTRIES.settings);
    // The books' index (D218): light, so no book's text is read before
    // the consent; the texts and the pictures wait in the archive.
    const booksText = textOf(BACKUP_ENTRIES.books);
    // The books' progress (D311), in a backup of everything written since.
    const progressText = textOf(BACKUP_ENTRIES.progress);
    // What was deleted on the device that wrote the file (D359).
    const removedText = textOf(BACKUP_ENTRIES.removed);
    await offerParts(file.name, {
      manifest,
      articles,
      ...(articles !== null && account !== null && account.count > 0
        ? { pictures: { bytes, refs: articles.refs, account } }
        : {}),
      vocabulary: vocabularyText === null ? null : fromVocabularyFile(vocabularyText),
      highlights: highlightsText === null ? null : fromMarksCopy(highlightsText),
      settings: settingsText === null ? null : fromSettingsFile(settingsText),
      books: booksText === null ? null : { index: fromBooksIndex(booksText), bytes, entries },
      progress: progressText === null ? null : fromProgressFile(progressText),
      removed: removedText === null ? null : fromRemovedFile(removedText),
    });
  } catch {
    closeImportOffer();
    transferStatus(describeError(ErrorCode.INTERNAL), "error");
  }
}

/**
 * The parts a backup holds, as the offer will show them: the articles laid
 * against the list so the offer can say how many are new, the rest
 * counted. A file with nothing in any part is said so, not offered.
 *
 * @param {string} name
 * @param {{
 *   manifest: import("../lib/store/backup-file.js").BackupManifest | null,
 *   articles: import("../lib/store/articles-file.js").ArticlesFile | null,
 *   pictures?: NonNullable<typeof pendingBackup>["pictures"],
 *   vocabulary: { rows: import("../lib/protocol.js").RestoreRow[], invalid: number } | null,
 *   highlights: { documents: import("../lib/store/marks-copy.js").CopyDoc[], invalid: number } | null,
 *   settings: import("../lib/config.js").ConfigPatch | null,
 *   books?: {
 *     index: { books: import("../lib/store/books-file.js").FileBook[], invalid: number },
 *     bytes: Uint8Array,
 *     entries: import("./zip.js").ZipEntryInfo[],
 *   } | null,
 *   progress?: { books: import("../lib/store/progress-file.js").BookProgress[], invalid: number } | null,
 *   removed?: { removed: import("../lib/store/removed.js").Removal[], invalid: number } | null,
 *   cloud?: Omit<NonNullable<NonNullable<typeof pendingBackup>["cloud"]>, "news" | "waiting">,
 * }} parts
 */
async function offerParts(name, parts) {
  const { cloud } = parts;
  const articles = parts.articles?.articles ?? [];
  const phrases = parts.vocabulary?.rows ?? [];
  const highlights = parts.highlights?.documents ?? [];
  const settings = parts.settings;
  const filed = parts.books?.index.books ?? [];
  // A device's own copy with nothing in it may still say what was deleted there.
  if (cloud === undefined && articles.length === 0 && phrases.length === 0 && highlights.length === 0 && settings === null && filed.length === 0) {
    closeImportOffer();
    transferStatus(t("reader_backup_nothing"), "error");
    return;
  }
  const metas = articles.length === 0 ? [] : await listArticles();
  // The books (D218) laid against the list the same way, so the offer
  // says how many are new; their pictures counted off the directory.
  const shelf = filed.length === 0 ? [] : await listBooks();
  const books =
    parts.books === undefined || parts.books === null
      ? null
      : {
          rows: filed,
          plan: booksImportPlan(filed, { books: shelf }),
          account: archiveAccount(new Map(filed.map((book) => [book.meta.id, book.pictures ?? []])), parts.books.entries),
          bytes: parts.books.bytes,
        };
  // Where the settings box starts (D310): ticked only over a device that
  // holds nothing yet. Asked once, as the offer is made - the box is the
  // reader's from then on.
  const settingsTicked = settings !== null && restoresSettingsUnasked(await heldHere());
  // The reading progress the file could move into documents already here
  // (D311): only a backup of everything is somebody's own other device - a
  // selection is a file from anybody, and where they stopped is not where
  // this reader did. The books' from their own entry, or off the index of
  // a backup written before the entry existed. Counted now, for the offer -
  // only what the press could really write, so an article whose text here
  // is another one is not counted: a box offered for a place that cannot
  // be taken would be offered again at every import. The press makes the
  // plan again.
  const bookProgress = parts.progress?.books ?? progressOfIndex(filed);
  // The deletions (D359), each way: what the file deleted that still
  // stands here, and what was deleted here that the file still holds. A
  // backup of everything alone - a selection deletes nothing and brings
  // back whatever it holds.
  const removed = parts.manifest?.scope === "everything" ? (parts.removed?.removed ?? []) : [];
  const removal =
    parts.manifest?.scope === "everything" ? await removalsOf({ removed, articles, books: filed, highlights }) : null;
  const phraseRemoval =
    parts.manifest?.scope === "everything" ? await phraseRemovalsOf({ removed, rows: phrases }) : null;
  const news =
    cloud === undefined
      ? null
      : await cloudNews(cloud.copy, cloud.turn, {
          metas: articles.length === 0 ? await listArticles() : metas,
          shelf: filed.length === 0 ? await listBooks() : shelf,
          removal,
          phraseRemoval,
        });
  /** @type {NonNullable<typeof pendingBackup>["progress"]} */
  let progress = null;
  if (
    parts.manifest?.scope === "everything" &&
    (articles.length > 0 || bookProgress.length > 0 || phrases.length > 0 || highlights.length > 0 || removal !== null || phraseRemoval !== null)
  ) {
    const plan = progressPlan(
      { articles, books: bookProgress },
      {
        articles: articles.length === 0 ? [] : metas,
        books: bookProgress.length === 0 ? [] : await listBooks(),
        positions: await allPositions(),
      },
      Date.now(),
    );
    const { same } = await placesInSameText(plan.articlePlaces);
    // The phrases the file decided later than this device did (D311, D357):
    // learned there and still being learned here - the reader's progress as
    // much as a place in a book is - put back to learning there, or saved
    // there with other meanings. The vocabulary is read only for a file
    // that holds a learned phrase or a dated change at all.
    const dated = phrases.some((row) => row.learnedAt !== undefined || row.changed !== undefined);
    const newer = dated
      ? newerPhrases(phrases, await allPhrases().catch(() => []), Date.now())
      : { learned: 0, relearned: 0, meanings: 0 };
    // The highlights and the documents' notes the file changed later than
    // this device did (D358), counted by the plan the press makes - the
    // marks of a book laid against its text first, as the press lays them.
    // Only for a file that holds a dated change at all: a backup from
    // before the moments can change nothing that stands, and costs nothing.
    const newerMarks = { marks: news?.updated ?? 0, docNotes: news?.renoted ?? 0 };
    if (news === null && highlights.some((doc) => doc.noteAt !== undefined || doc.marks.some((mark) => mark.changed !== undefined))) {
      // The list read above is empty for a file without articles; the
      // highlights may still be of articles that are here.
      const [here, shelf, standing] = await Promise.all([
        articles.length === 0 ? listArticles() : metas,
        listBooks(),
        allMarksRows(),
      ]);
      const laid = await layBookMarks(highlights, shelf, new Set());
      const plan = marksImportPlan(
        laid.documents,
        { articles: here, books: shelf, ...standing },
        { newer: true, now: Date.now() },
      );
      newerMarks.marks = plan.updated;
      newerMarks.docNotes = plan.renoted;
    }
    progress = {
      books: bookProgress,
      documents: plannedDocuments({ ...plan, articlePlaces: same }),
      // The documents already here whose tags the file changes (D333, D356).
      tagged: plannedTagged(plan),
      // The documents already here whose title was changed later in the
      // file (D356).
      titled: plannedTitled(plan),
      ...newer,
      ...newerMarks,
      // The documents here the file would delete, by title, the ones it
      // would have deleted if they had not been used here since (D368),
      // and how many of the file's documents stay out because they were
      // deleted here.
      removing: removal?.documents ?? [],
      staying: removal?.staying ?? [],
      leftOut: removal?.leftOutDocuments ?? 0,
      // The highlights the same way (D360), named by their words.
      removingMarks: byPlace(removal?.marks ?? []).map(({ docId, key, title, within = "" }) => ({ docId, key, title, within })),
      leftOutMarks: removal?.leftOutMarks ?? 0,
      // And the saved phrases (D361).
      removingPhrases: (phraseRemoval?.leaving ?? []).map(({ key, phrase }) => ({
        key,
        title: phrase.phrase,
        meanings: phrase.translations,
      })),
      leftOutPhrases: phraseRemoval?.leftOut.size ?? 0,
    };
  }
  // Without a press (D407) nothing that is here is deleted: what the copy
  // would take away is left out of the plan, and named to the page that
  // asked, for the reader to decide on with a press.
  /** @type {string[]} */
  let waiting = [];
  if (cloud?.turn.own === true && progress !== null) {
    waiting = [...progress.removing, ...progress.removingMarks, ...progress.removingPhrases].map(({ key }) => key);
    progress = { ...progress, removing: [], removingMarks: [], removingPhrases: [] };
  }
  if (cloud !== undefined && news !== null) {
    // Stop needs no frame, and a file picked while the copy was being laid
    // against the library has it already.
    if (cloud.turn.stopped()) return cloud.settle({ end: "cancelled" });
    if (pendingImport !== null || pendingBackup !== null || importBusy) return cloud.settle({ end: "gone" });
    if (!bringsAnything(news, progress)) {
      await keepDeletions(removal, phraseRemoval, new Set(waiting));
      return cloud.settle({ end: "nothing", missing: news.missing.map(({ title }) => title), waiting });
    }
  }
  // A file that was still being read when a copy from the server came up.
  pendingBackup?.cloud?.settle({ end: "gone" });
  pendingImport = null;
  pendingBackup = {
    name,
    manifest: parts.manifest,
    articles,
    newArticles: importPlan(metas.map((meta) => meta.url), articles).toAdd,
    invalid:
      (parts.articles?.invalid ?? 0) +
      (parts.vocabulary?.invalid ?? 0) +
      (parts.highlights?.invalid ?? 0) +
      (parts.books?.index.invalid ?? 0),
    ...(parts.pictures === undefined ? {} : { pictures: parts.pictures }),
    phrases,
    highlights,
    settings,
    settingsTicked,
    removed,
    books,
    progress,
    ...(cloud === undefined || news === null ? {} : { cloud: { ...cloud, news, waiting } }),
  };
  if (cloud?.turn.own === true) {
    // No frame, and its box as the frame would have it: ticked, for each
    // rule behind it takes the later of two versions.
    if (importReadingProgress !== null) importReadingProgress.checked = true;
    return runBackup();
  }
  cloud?.turn.waiting();
  transferStatus("");
  renderImportOffer();
}

/**
 * The moment of consent for the backup of everything (D213): what the file
 * is - when and by which version it was written - and what it holds, one
 * line per part, with the lists of what is new and of what would be deleted
 * here and the box that decides about the settings. Titles came from somebody's
 * page once, so they enter as text - the rows' own rule.
 */
function renderBackupOffer() {
  if (importConfirm === null || pendingBackup === null) return;
  const offer = pendingBackup.cloud === undefined ? pendingBackup : newsAlone(pendingBackup, pendingBackup.cloud.news);
  importConfirm.hidden = false;

  if (importSummary !== null) {
    importSummary.textContent =
      offer.manifest === null
        ? t("reader_backup_summary_highlights", [offer.name])
        : t("reader_backup_summary", [
            offer.name,
            new Date(offer.manifest.createdAt).toLocaleDateString(uiLocale()),
            offer.manifest.app,
          ]);
    if (offer.cloud !== undefined) importSummary.textContent = cloudOfferLine(offer.cloud);
  }

  if (importParts !== null) {
    /** @type {string[]} */
    const lines = [];
    if (offer.articles.length > 0) {
      lines.push(plural(offer.articles.length, "reader_backup_part_articles", [offer.newArticles.length.toLocaleString()]));
    }
    // The books (D218) beside the articles, with how many are new; the
    // pictures' line counts the articles' and the books' together - one
    // number for what the file's pictures come to.
    if (offer.books !== null && offer.books.rows.length > 0) {
      lines.push(
        plural(offer.books.rows.length, "reader_backup_part_books", [offer.books.plan.toAdd.length.toLocaleString()]),
      );
    }
    const pictured = {
      count: (offer.pictures?.account.count ?? 0) + (offer.books?.account.count ?? 0),
      bytes: (offer.pictures?.account.bytes ?? 0) + (offer.books?.account.bytes ?? 0),
    };
    if (pictured.count > 0) {
      lines.push(plural(pictured.count, "reader_import_pictures", [megabytes(pictured.bytes)]));
    }
    if (offer.phrases.length > 0) {
      // The pairs by name, not by count: a count would need its own plural
      // inside a sentence that already has one.
      const pairs = [...new Set(offer.phrases.map((row) => `${row.langFrom}\t${row.langTo}`))].map((key) => {
        const [from = "", to = ""] = key.split("\t");
        return pairLabel(from, to);
      });
      lines.push(plural(offer.phrases.length, "reader_backup_part_phrases", [pairs.join(", ")]));
    }
    const marks = offer.highlights.reduce((sum, doc) => sum + doc.marks.length, 0);
    if (marks > 0) lines.push(plural(marks, "reader_backup_part_highlights"));
    // The notes on whole documents the file holds (D282), with their rule:
    // a document that has a note keeps it.
    const noted = offer.highlights.filter((doc) => doc.note !== undefined).length;
    if (noted > 0) lines.push(plural(noted, "reader_backup_part_doc_notes"));
    if (offer.cloud !== undefined) lines.push(...newsLines(offer.cloud.news));
    // What the box under the list is about (D311): the documents already
    // here in which the file's place or read mark is the newer one.
    if (offer.progress !== null && offer.progress.documents > 0) {
      lines.push(plural(offer.progress.documents, "reader_backup_part_progress"));
    }
    if (offer.progress !== null && offer.progress.tagged > 0) {
      lines.push(plural(offer.progress.tagged, "reader_backup_part_tags"));
    }
    if (offer.progress !== null && offer.progress.titled > 0) {
      lines.push(plural(offer.progress.titled, "reader_backup_part_titles"));
    }
    if (offer.progress !== null && offer.progress.learned > 0) {
      lines.push(plural(offer.progress.learned, "reader_backup_part_learned"));
    }
    if (offer.progress !== null && offer.progress.relearned > 0) {
      lines.push(plural(offer.progress.relearned, "reader_backup_part_relearned"));
    }
    if (offer.progress !== null && offer.progress.meanings > 0) {
      lines.push(plural(offer.progress.meanings, "reader_backup_part_meanings"));
    }
    if (offer.progress !== null && offer.progress.marks > 0) {
      lines.push(plural(offer.progress.marks, "reader_backup_part_newer_marks"));
    }
    if (offer.progress !== null && offer.progress.docNotes > 0) {
      lines.push(plural(offer.progress.docNotes, "reader_backup_part_newer_doc_notes"));
    }
    // What the import would delete here (D359), each document by its
    // title under the line that counts them: nothing goes without having
    // been named first.
    const removing = offer.progress === null ? [] : offer.progress.removing;
    const removingAt = removing.length > 0 ? lines.length : -1;
    if (removing.length > 0) lines.push(plural(removing.length, "reader_backup_part_removed"));
    // And what was deleted there and stays, with the reason (D368): a
    // document the reader deleted on the other device is still here after
    // the import, and nothing else would say that this is as it should be.
    const staying = offer.progress === null ? [] : offer.progress.staying;
    const stayingAt = staying.length > 0 ? lines.length : -1;
    if (staying.length > 0) lines.push(plural(staying.length, "reader_backup_part_kept"));
    if (offer.progress !== null && offer.progress.leftOut > 0) {
      lines.push(plural(offer.progress.leftOut, "reader_backup_part_left_out"));
    }
    // And the highlights (D360), each by its first words.
    const removingMarks = offer.progress === null ? [] : offer.progress.removingMarks;
    const removingMarksAt = removingMarks.length > 0 ? lines.length : -1;
    if (removingMarks.length > 0) lines.push(plural(removingMarks.length, "reader_backup_part_removed_marks"));
    if (offer.progress !== null && offer.progress.leftOutMarks > 0) {
      lines.push(plural(offer.progress.leftOutMarks, "reader_backup_part_left_out_marks"));
    }
    const removingPhrases = offer.progress === null ? [] : offer.progress.removingPhrases;
    const removingPhrasesAt = removingPhrases.length > 0 ? lines.length : -1;
    if (removingPhrases.length > 0) lines.push(plural(removingPhrases.length, "reader_backup_part_removed_phrases"));
    if (offer.progress !== null && offer.progress.leftOutPhrases > 0) {
      lines.push(plural(offer.progress.leftOutPhrases, "reader_backup_part_left_out_phrases"));
    }
    if (offer.invalid > 0) lines.push(plural(offer.invalid, "reader_import_unreadable"));
    importParts.replaceChildren(
      ...lines.map((line, index) => {
        const item = document.createElement("li");
        item.textContent = line;
        // The articles stand under the line that counts them - the first,
        // when there is one: below the whole list they read as more of the
        // last line, and that line may be about documents to be deleted
        // (D359). The new ones alone (D371): the line counts them, and the
        // others are in the reading list already.
        if (index === 0 && offer.articles.length > 0) {
          item.append(...offerList(articleRows(offer.newArticles), t("reader_import_list_new")));
        }
        if (index === removingAt) item.append(...offerList(documentRows(removing), t("reader_import_list_removed")));
        if (index === stayingAt) item.append(...offerList(documentRows(staying), t("reader_import_list_kept")));
        // A highlight by its first words and the document they are in.
        if (index === removingMarksAt) {
          const rows = removingMarks.map(({ title, within }) => ({ title: firstWords(title), facts: [within] }));
          item.append(...offerList(rows, t("reader_import_list_removed_marks")));
        }
        // A phrase with its meanings, as on the saved phrases' page.
        if (index === removingPhrasesAt) {
          const rows = byTitle(removingPhrases.map(({ title, meanings }) => ({ title: firstWords(title), facts: [meanings.join("; ")] })));
          item.append(...offerList(rows, t("reader_import_list_removed_phrases")));
        }
        return item;
      }),
    );
    importParts.hidden = lines.length === 0;
  }

  // The list's own offer's; a backup's articles stand in its first line.
  importSample?.replaceChildren();

  if (importSettingsRow !== null) importSettingsRow.hidden = offer.settings === null;
  if (importSettings !== null) importSettings.checked = offer.settingsTicked;
  // The progress box (D311): there only when the file has something newer
  // for what is already here - a later place, a read mark, tags or a title
  // in a document, a phrase whose learned state or meanings were decided
  // later there, a highlight or a document's note changed later there.
  // Ticked for the reader (Michał's call): the file is a backup of
  // everything, which only ever comes from a device of their own, and each
  // of its rules takes the later of two versions (D356, D357, D358) - a
  // later place, a mark, a set of tags or a title changed later, a
  // phrase's learned state and meanings, a highlight's colour and note -
  // so an old file can take nothing back. One press leaves the import as
  // it always was.
  if (importReadingProgressRow !== null) {
    importReadingProgressRow.hidden =
      offer.progress === null ||
      (offer.progress.documents === 0 &&
        offer.progress.tagged === 0 &&
        offer.progress.titled === 0 &&
        offer.progress.learned === 0 &&
        offer.progress.relearned === 0 &&
        offer.progress.meanings === 0 &&
        offer.progress.marks === 0 &&
        offer.progress.docNotes === 0 &&
        offer.progress.removing.length === 0 &&
        offer.progress.leftOut === 0 &&
        offer.progress.removingMarks.length === 0 &&
        offer.progress.leftOutMarks === 0 &&
        offer.progress.removingPhrases.length === 0 &&
        offer.progress.leftOutPhrases === 0);
  }
  if (importReadingProgress !== null) importReadingProgress.checked = true;
  if (offer.cloud === undefined) return;

  const old = isOldCopy(offer.cloud.copy.sentAt, Date.now());
  if (importOld !== null) importOld.hidden = !old;
  if (importRun !== null) importRun.textContent = old ? t("reader_cloud_receive_anyway") : t("action_download");
  sayCloudSize();
  importConfirm.scrollIntoView({ block: "nearest" });
}

/**
 * An offer's parts with the ones that bring nothing here left out (D365):
 * what the reader's other device holds is mostly what is here already, and
 * the frame of a download lists only what the press would change.
 *
 * @param {NonNullable<typeof pendingBackup>} offer
 * @param {import("./cloud-receive.js").CloudNews} news
 * @returns {NonNullable<typeof pendingBackup>}
 */
function newsAlone(offer, news) {
  const articles = news.coming.flatMap(({ filed }) => (filed.kind === "article" ? [filed.article] : []));
  const books = news.coming.flatMap(({ filed }) => (filed.kind === "book" ? [filed.book] : []));
  return {
    ...offer,
    articles: articles.length === 0 ? [] : offer.articles,
    newArticles: articles,
    books: offer.books === null || books.length === 0 ? null : { ...offer.books, plan: { ...offer.books.plan, toAdd: books } },
    phrases: [],
    highlights: [],
  };
}

/**
 * The lines about the phrases and the highlights a download adds, each only
 * when there are any.
 *
 * @param {import("./cloud-receive.js").CloudNews} news
 * @returns {string[]}
 */
function newsLines({ phrases, counted, highlights, docNotes }) {
  const pairs = [...new Set(phrases.map((row) => pairLabel(row.langFrom, row.langTo)))];
  return [
    ...(phrases.length > 0 ? [plural(phrases.length, "reader_cloud_part_phrases", [pairs.join(", ")])] : []),
    ...(counted > 0 ? [plural(counted, "reader_backup_part_counted")] : []),
    ...(highlights > 0 ? [plural(highlights, "reader_cloud_part_highlights")] : []),
    ...(docNotes > 0 ? [plural(docNotes, "reader_cloud_part_doc_notes")] : []),
  ];
}

/**
 * Whose copy the frame is about and when it was sent; which of them it is,
 * when several devices have sent one.
 *
 * @param {NonNullable<NonNullable<typeof pendingBackup>["cloud"]>} cloud
 * @returns {string}
 */
function cloudOfferLine({ copy, turn }) {
  const sent = momentSaid(copy.sentAt);
  const line = copy.device.length > 0 ? t("reader_cloud_offer", [copy.device, sent]) : t("reader_cloud_offer_unnamed", [sent]);
  if (turn.count === 1) return line;
  return `${t("reader_cloud_offer_which", [turn.at.toLocaleString(), turn.count.toLocaleString()])} ${line}`;
}

/**
 * How much the press would download: the documents deleted here come too
 * when the box is not ticked, so the line follows the box.
 */
function sayCloudSize() {
  const bytes = pendingBackup?.cloud?.news.bytes;
  if (importSize === null || bytes === undefined) return;
  const coming = importReadingProgress?.checked === true ? bytes.ticked : bytes.all;
  importSize.hidden = coming === 0;
  importSize.textContent = t("reader_cloud_offer_size", [fileSize(coming)]);
}

/**
 * The press that writes the backup (D213), part by part, each through the
 * importer it always had and every one adding, never overwriting: the
 * articles with their pictures and positions first; then the books
 * (D218), each the way its own import writes it; then the vocabulary,
 * through the background, which owns every write to it; then the
 * highlights - after the articles and the books, so the marks that came
 * in with an article meet themselves and are left out, and a book's find
 * their book and are laid against its text (D223); the settings last,
 * when the box says so. One report, the parts' sentences in a row.
 *
 * A copy from the reader's server (D365) goes the same way with three
 * differences: its documents are fetched one at a time, each written before
 * the next is asked for; its bar, its Stop and its report are the copy's
 * page's; and the report says what was done and nothing about what was
 * here already, which is most of such a copy.
 */
async function runBackup() {
  if (pendingBackup === null || importRun === null || importBusy) return;
  const offered = pendingBackup;
  const { cloud } = offered;
  const pressedAt = Date.now();
  // Whether the progress made on the other device is taken (D311): the box
  // as it stands at the press, and only while it is on the page - or, in a
  // download, unless it stands there unticked: with nothing to ask about,
  // there are still the dates of what is the same on both devices.
  const takesProgress =
    offered.progress !== null &&
    importReadingProgress !== null &&
    (importReadingProgressRow?.hidden === false || cloud !== undefined) &&
    importReadingProgress.checked;
  /** @type {import("./cloud-receive.js").Ending | null} */
  let ending = null;
  /** What is new here now, for a download that says so elsewhere than in its report (D407). */
  const brought = { documents: 0, phrases: 0, highlights: 0 };
  let phrasesKept = true;
  if (cloud !== undefined) {
    pendingBackup = null;
    renderImportOffer();
    cloud.turn.show(0, t("reader_import_progress_preparing"));
    cloud.turn.working();
  }
  setImportBusy(true, cloud !== undefined);
  transferStatus("");
  try {
    // The press is answered before the first write: the frame above is
    // painted, then the work is counted for the bar.
    await nextPaint();
    // The deletions go with the same box (D359): the plan made again
    // against the library as it stands at the press. Ticked, a document
    // deleted here stays out of what the file adds; unticked, the import
    // adds everything the file holds, as it always did, and a document it
    // brings back stops being a deleted one (`forgetRemoval`).
    const removal = takesProgress
      ? await removalsOf({
          removed: offered.removed,
          articles: offered.articles,
          books: offered.books?.rows ?? [],
          highlights: offered.highlights,
        })
      : null;
    /** @param {string} id an article's address or a book's id, as the file has it */
    const staysOut = (id) => removal !== null && removal.leftOut.has(removal.filedKeys.get(id) ?? "");
    /**
     * A document's highlights less those deleted here (D360).
     *
     * @param {import("../lib/reader/marks.js").Mark[]} marks
     */
    const comingMarks = (marks) =>
      removal === null ? marks : marks.filter((mark) => !removal.leftOut.has(removal.markKeys.get(mark) ?? ""));
    const filedArticles = offered.articles
      .filter((article) => !staysOut(article.url))
      .map((article) => (article.marks === undefined ? article : { ...article, marks: comingMarks(article.marks) }));
    const adding = importPlan((await listArticles()).map((meta) => meta.url), filedArticles).toAdd;
    const shelved = (offered.books === null ? [] : offered.books.plan.toAdd).filter((book) => !staysOut(book.meta.id));
    const leftOut =
      offered.articles.length - filedArticles.length + ((offered.books?.plan.toAdd.length ?? 0) - shelved.length);
    // The highlights of an article that stays out stay out with it: said
    // once, by the sentence about the article, and not again as highlights
    // whose document is missing.
    const filedMarks = offered.highlights
      .filter((doc) => doc.kind !== "article" || !staysOut(doc.url))
      .map((doc) => ({ ...doc, marks: comingMarks(doc.marks) }));
    const units = importUnits({
      articles: cloud === undefined ? adding.length : 0,
      pictures:
        offered.pictures === undefined
          ? 0
          : pictureCount(offered.pictures.refs, adding.map((article) => article.url)),
      books:
        cloud === undefined
          ? shelved.map((book) => ({ parts: book.meta.segmentCount, pictures: (book.pictures ?? []).length }))
          : [],
      phrases: cloud === undefined ? offered.phrases.length : cloud.news.phrases.length + cloud.news.counted,
      highlights: filedMarks.length,
    });
    const fetched = cloud === undefined ? null : comingDocuments(cloud.copy.named, cloud.turn.standing, adding, shelved);
    const meter = progressMeter(
      units.total + (fetched?.whole ?? []).reduce((sum, document) => sum + comingUnits(document), 0),
      cloud === undefined ? paintImportProgress : cloud.turn.show,
    );
    /** @type {string[]} */
    const sentences = [];
    const received = cloud === undefined || fetched === null ? null : await receiveHere(cloud, fetched.whole, meter, sentences);
    // A download the reader stopped, or one this device could not write,
    // ends with the documents it has brought and their highlights: the rest
    // of the copy is still news to the next press.
    const cut = received !== null && (received.stopped || received.failed);
    if (cloud === undefined && offered.articles.length > 0) {
      // No stage for a file whose articles are all here already: "0 of 0"
      // says nothing, and the first line stands until the next part.
      const onArticle = adding.length > 0 ? articlesStage(meter, adding.length, units.articles) : undefined;
      await nextPaint();
      const report = await importArticles(filedArticles, onArticle);
      const pictured = await writePictures(offered.pictures, report.urls, meter);
      sentences.push(plural(report.added, "reader_import_added"));
      if (report.skipped > 0) sentences.push(plural(report.skipped, "reader_import_skipped"));
      if (pictured.count > 0) {
        sentences.push(plural(pictured.count, "reader_import_pictures_added", [megabytes(pictured.bytes)]));
      }
    }
    if (cloud === undefined && offered.books !== null && offered.books.rows.length > 0) {
      const report =
        shelved.length > 0 ? await importBooks(shelved, offered.books.bytes, meter) : { added: 0, unreadable: 0 };
      sentences.push(plural(report.added, "reader_import_books_added"));
      if (offered.books.plan.skipped > 0) {
        sentences.push(plural(offered.books.plan.skipped, "reader_import_books_skipped"));
      }
      if (report.unreadable > 0) sentences.push(plural(report.unreadable, "reader_import_unreadable"));
    }
    // The phrases deleted for good on either side (D361), by the same box:
    // the ones deleted here stay out of what is sent, and the ones the
    // frame named go with it.
    const phraseRemoval =
      takesProgress && !cut ? await phraseRemovalsOf({ removed: offered.removed, rows: offered.phrases }) : null;
    const filedPhrases =
      phraseRemoval === null
        ? offered.phrases
        : offered.phrases.filter((row) => !phraseRemoval.leftOut.has(phraseRemoval.rowKeys.get(row) ?? ""));
    const comingPhrases = cloud === undefined ? filedPhrases : cut ? [] : await phrasesNewHere(filedPhrases, takesProgress);
    const namedPhrases = new Set((offered.progress?.removingPhrases ?? []).map((phrase) => phrase.key));
    const leavingPhrases = (phraseRemoval?.leaving ?? []).filter((one) => namedPhrases.has(one.key));
    const unnamedPhrases = new Set(
      (phraseRemoval?.leaving ?? []).filter((one) => !namedPhrases.has(one.key)).map((one) => one.key),
    );
    const phraseDeletions = (phraseRemoval?.toRecord ?? []).filter((row) => !unnamedPhrases.has(row.key));
    if (comingPhrases.length > 0 || leavingPhrases.length > 0 || phraseDeletions.length > 0) {
      // One message, written by the background: the line says how many are
      // on their way, and the bar takes their share when the answer comes.
      meter.stage(() => t("reader_import_progress_phrases", [comingPhrases.length.toLocaleString()]), units.phrases);
      await nextPaint();
      const answer = asResult(
        await webext().runtime.sendMessage({
          kind: Message.RESTORE_VOCABULARY,
          rows: comingPhrases,
          // What the file decided later goes with the box (D311, D357): the
          // background writes the vocabulary, so it is told what the reader
          // chose.
          ...(takesProgress ? { newer: true } : {}),
          ...(leavingPhrases.length === 0
            ? {}
            : {
                leaving: leavingPhrases.map(({ phrase }) => ({
                  langFrom: phrase.langFrom,
                  langTo: phrase.langTo,
                  normalized: phrase.normalized,
                })),
              }),
          ...(phraseDeletions.length === 0 ? {} : { removed: phraseDeletions }),
        }),
      );
      if (answer.ok) {
        const report = /** @type {import("../lib/protocol.js").RestoreReport} */ (answer.value);
        brought.phrases = report.added;
        if (cloud === undefined || report.added > 0) sentences.push(plural(report.added, "vocab_import_added"));
        if (cloud === undefined && report.skipped > 0) sentences.push(plural(report.skipped, "vocab_import_skipped"));
        if (report.sentenced > 0) sentences.push(plural(report.sentenced, "reader_backup_phrases_sentenced"));
        if (report.counted > 0) sentences.push(plural(report.counted, "reader_backup_phrases_counted"));
        if (report.learned > 0) sentences.push(plural(report.learned, "reader_backup_learned_done"));
        if (report.relearned > 0) sentences.push(plural(report.relearned, "reader_backup_relearned_done"));
        if (report.meanings > 0) sentences.push(plural(report.meanings, "reader_backup_meanings_done"));
        if (report.removed > 0) sentences.push(plural(report.removed, "reader_backup_removed_phrases_done"));
        const outPhrases = phraseRemoval?.leftOut.size ?? 0;
        if (outPhrases > 0) sentences.push(plural(outPhrases, "reader_backup_left_out_phrases_done"));
      } else {
        phrasesKept = false;
        sentences.push(describeError(answer.code));
      }
    }
    // The highlights deleted on the other device (D360), before the file's
    // are added: a highlight given another shape there comes as a deletion
    // of the old one and a new one over the same words, and the new one
    // would be left out as overlapping while the old still stood.
    const namedMarks = new Set((offered.progress?.removingMarks ?? []).map((mark) => `${mark.docId}\n${mark.key}`));
    const leavingMarks = cut
      ? []
      : (removal?.marks ?? []).filter((mark) => namedMarks.has(`${mark.docId}\n${mark.key}`));
    if (leavingMarks.length > 0) await deleteMarksHere(leavingMarks);
    const comingDocs = received !== null && cut ? marksOfWritten(filedMarks, received.written) : filedMarks;
    if (comingDocs.length > 0) {
      meter.stage(() => t("reader_import_progress_highlights"), units.highlights);
      await nextPaint();
      await restoreMarks();
      const [articles, books] = await Promise.all([listArticles(), listBooks()]);
      // A book's marks laid against its text first (D223): a book that
      // stood here before this import may be cut otherwise than the one
      // the file's anchors count on. A book this same import just wrote
      // came with the file's own parts, so its anchors fit as they are.
      const written = new Set(shelved.map((book) => book.meta.id));
      const laid = await layBookMarks(comingDocs, books, written);
      // Read after the laying, which can take seconds: the plan replaces a
      // document's highlights whole, and one drawn meanwhile must be in it.
      const standing = await allMarksRows();
      // With the box, a mark and a document's note that stand on both
      // devices follow the file where it changed them later (D358).
      const how = { newer: takesProgress && !cut, now: Date.now() };
      const plan = marksImportPlan(laid.documents, { articles, books, ...standing }, how);
      // The rows as the plan lays them, document notes included (D282): a
      // target's note is written only where the plan changes it.
      if (planWrites(plan)) await putMarksRows(rowsOfPlan(plan));
      brought.highlights = plan.added;
      if (cloud === undefined || plan.added > 0) sentences.push(plural(plan.added, "reader_marks_import_done"));
      if (plan.notes > 0) sentences.push(plural(plan.notes, "reader_marks_import_notes_done"));
      if (plan.updated > 0) sentences.push(plural(plan.updated, "reader_backup_newer_marks_done"));
      if (plan.renoted > 0) sentences.push(plural(plan.renoted, "reader_backup_newer_doc_notes_done"));
      // A copy from the server says no more of them: a document it could
      // not bring is named with its own reason, and what stood here already
      // was here at every download before this one.
      if (cloud === undefined) sentences.push(...marksImportNotes(plan, 0));
      if (cloud === undefined || plan.added > 0) sentences.push(...unplacedNotes(laid.unplaced));
    }
    if (leavingMarks.length > 0 || comingDocs.length > 0) await rereadMarks();
    // The reading progress (D311), when its box is ticked: after every part
    // that adds, so a document this import brought is already here with the
    // file's own place and is left as it came.
    if (takesProgress && !cut && offered.progress !== null) {
      const report = await takeProgress(offered.articles, offered.progress.books);
      if (cloud !== undefined) await takeMoments(offered.articles, offered.progress.books);
      // Said only when something moved: the box may stand for the phrases
      // alone, and "0 documents" would read as a failure.
      if (report.documents > 0) sentences.push(plural(report.documents, "reader_backup_progress_done"));
      if (report.tagged > 0) sentences.push(plural(report.tagged, "reader_backup_tags_done"));
      if (report.titled > 0) sentences.push(plural(report.titled, "reader_backup_titles_done"));
      if (report.kept > 0) sentences.push(plural(report.kept, "reader_backup_progress_kept"));
    }
    // The deletions the file brought (D359), after every part that adds or
    // moves: the documents the frame named leave, and the deletions this
    // device now knows of are kept, for the next device and against the
    // next file. Deleted without a moment of its own - the row that
    // remembers each is the file's, written below with the file's moment.
    // Only what the frame named: a document that came under the plan after
    // the offer was made stays, and its deletion is not kept either. Nor
    // does one leave that the reader has opened since the press (D370) - a
    // download takes minutes, and may be read through.
    if (removal !== null && !cut) {
      const named = new Set((offered.progress?.removing ?? []).map((doc) => doc.docId));
      const places = await allPositions();
      const leaving = removal.documents.filter(
        (doc) => named.has(doc.docId) && (places.get(doc.docId)?.updatedAt ?? 0) <= pressedAt,
      );
      const unnamed = new Set([
        ...removal.documents.filter((doc) => !leaving.includes(doc)).map((doc) => doc.key),
        ...removal.marks.filter((mark) => !leavingMarks.includes(mark)).map((mark) => mark.key),
      ]);
      for (const doc of leaving) {
        if (doc.kind === "book") await deleteBook(doc.docId);
        else {
          await deleteArticle(doc.docId);
          // As for the reader's own deletion (D124).
          setKeepDeclined(doc.docId, true);
        }
      }
      await recordRemoved(removal.toRecord.filter((row) => !unnamed.has(row.key)));
      if (leaving.length > 0) sentences.push(plural(leaving.length, "reader_backup_removed_done"));
      if (leftOut > 0) sentences.push(plural(leftOut, "reader_backup_left_out_done"));
      if (leavingMarks.length > 0) sentences.push(plural(leavingMarks.length, "reader_backup_removed_marks_done"));
      if (removal.leftOutMarks > 0) sentences.push(plural(removal.leftOutMarks, "reader_backup_left_out_marks_done"));
    }
    if (offered.settings !== null && importSettings !== null && importSettings.checked) {
      await writeConfig(offered.settings);
      sentences.push(t("reader_backup_settings_done"));
    }
    if (cloud === undefined || received === null) reportImport(sentences.join(" "));
    else {
      const missing = [...(fetched?.missing ?? []), ...received.missing];
      const said = receivingSaid({ ...received, missing }, sentences, cloud.turn.kind);
      brought.documents = received.written.length;
      ending = {
        ...said,
        waiting: cloud.waiting,
        brought,
        complete: !said.last && phrasesKept && missing.length + received.damaged.length + received.newer.length === 0,
        fault: received.failed || !phrasesKept ? UNWRITTEN : received.fault,
      };
    }
    await refreshLibrary();
    void refreshBackupLine();
  } catch {
    // The offer stays open: an error must not eat the file the reader
    // already picked and read. A download has nothing to keep: it is read
    // again at the next press, and goes on from what is here.
    if (cloud === undefined) transferStatus(t("reader_list_write_failed"), "error");
    else ending = { ...cutShort(), whole: false, last: true, brought, fault: UNWRITTEN };
  } finally {
    setImportBusy(false);
  }
  if (ending !== null) cloud?.settle(ending);
  // What a file brought is new to the cloud; what a download brought is from there (D406).
  if (cloud === undefined) cloudCopy.sendByItself();
}

/**
 * A download that ended on this device's own database, with parts of it
 * written and no count of them.
 *
 * @returns {{ end: "written", text: string, tone: "error" }}
 */
function cutShort() {
  return { end: "written", text: `${t("reader_cloud_receive_cut_short")} ${t("reader_list_write_failed")}`, tone: "error" };
}

/**
 * The documents of a copy on the reader's server, brought here (D365): the
 * text and the pictures of one, then the next (`lib/cloud/receive.js`),
 * each written the way a backup's is. What they come to is added to the
 * report's sentences.
 *
 * @param {NonNullable<NonNullable<typeof pendingBackup>["cloud"]>} cloud
 * @param {import("./cloud-receive.js").Coming[]} documents
 * @param {import("../lib/reader/import-progress.js").ProgressMeter} meter
 * @param {string[]} sentences
 */
async function receiveHere({ turn }, documents, meter, sentences) {
  let pictures = { count: 0, bytes: 0 };
  const report = await receiveDocuments({
    storage: turn.storage,
    key: turn.key,
    standing: turn.standing,
    documents,
    stopped: turn.stopped,
    open: async ({ filed }, text, drawn) =>
      filed.kind === "article" ? await articleOf(filed.article, text, drawn) : await bookOf(filed.book, text, drawn),
    write: async (opened, { filed }) => {
      const written =
        "article" in opened
          ? await writeArticle(opened.article, opened.pictures)
          : filed.kind === "book" && (await writeBook(filed.book, opened.segments, () => opened.pictures));
      const summary = picturesSummary(opened.pictures);
      if (written) pictures = { count: pictures.count + summary.count, bytes: pictures.bytes + summary.bytes };
      return written;
    },
    onStep: async (at, document) => {
      const line = [at.toLocaleString(), documents.length.toLocaleString(), document.title];
      meter.stage(() => t("reader_cloud_stage_document", line), comingUnits(document));
      await nextPaint();
    },
  });
  const books = report.written.filter(({ filed }) => filed.kind === "book").length;
  const articles = report.written.length - books;
  if (articles > 0) sentences.push(plural(articles, "reader_import_added"));
  if (books > 0) sentences.push(plural(books, "reader_import_books_added"));
  if (pictures.count > 0) {
    sentences.push(plural(pictures.count, "reader_import_pictures_added", [megabytes(pictures.bytes)]));
  }
  return report;
}

/**
 * One downloaded article into the list with its pictures, or not at all:
 * without them it would stand here as whole, and no later download would
 * bring them.
 *
 * @param {import("../lib/store/articles-file.js").FileArticle} article
 * @param {import("../lib/reader/pictures.js").PictureRow[]} pictures
 * @returns {Promise<boolean>}
 */
async function writeArticle(article, pictures) {
  let added = false;
  try {
    const report = await importArticles([article]);
    added = report.added > 0;
    // Saved here while it was on its way: this device's own copy stays.
    if (!added || pictures.length === 0) return true;
    for (const row of pictures) await putPicture(row);
    await setPictures(article.url, picturesSummary(pictures));
    return true;
  } catch (error) {
    console.warn("re/read: a downloaded article could not be written", error);
    if (added) await deleteArticle(article.url).catch(() => undefined);
    return false;
  }
}

/**
 * The rows of a copy's phrases that would write anything here
 * (`phrasesToTake`).
 *
 * @param {import("../lib/protocol.js").RestoreRow[]} rows
 * @param {boolean} takesNewer
 */
async function phrasesNewHere(rows, takesNewer) {
  const { added, raised } = phrasesToTake(rows, await allPhrases(), takesNewer, Date.now());
  return [...added, ...raised];
}

/**
 * The highlights of the documents a download has just written, out of the
 * whole copy's.
 *
 * @param {import("../lib/store/marks-copy.js").CopyDoc[]} docs
 * @param {import("./cloud-receive.js").Coming[]} written
 */
function marksOfWritten(docs, written) {
  const addresses = new Set(written.map(({ id }) => id));
  const books = written.flatMap(({ filed }) => (filed.kind === "book" ? [filed.book.meta] : []));
  return docs.filter((doc) => (doc.kind === "article" ? addresses.has(doc.url) : booksOf(doc, books).length > 0));
}

/**
 * The dates of what is the same here and in a copy from the server
 * (`momentsAlone`), after its progress has been taken.
 *
 * @param {import("../lib/store/articles-file.js").FileArticle[]} articles
 * @param {import("../lib/store/progress-file.js").BookProgress[]} books
 */
async function takeMoments(articles, books) {
  const [metas, shelf] = await Promise.all([listArticles(), listBooks()]);
  const moved = momentsAlone({ articles, books }, { articles: metas, books: shelf }, Date.now());
  for (const { url, changed } of moved.articles) await setArticleMoments(url, changed);
  for (const { id, changed } of moved.books) await setBookMoments(id, changed);
}

/**
 * The file's deletions laid against this library, and this library's
 * against the file's documents (D359, `removalPlan`) - or nothing when
 * neither side has deleted anything, which is every file from before the
 * deletions were remembered over a library that deleted nothing since.
 *
 * The digests are worked out here, where the stores are: every document
 * of the file, so a deletion made here can hold against it and a deletion
 * the file lists of a document it still holds can be told void; and every
 * document here only when the file deletes anything at all. A document
 * here is weighed by everything its rows date - the row itself, where the
 * reader stopped, its highlights and its note.
 *
 * The highlights are weighed one by one in the same plan (D360), and only
 * when either side has deleted any: each by when it was drawn and what was
 * changed on it since. One in a document that goes, or stays out, is that
 * document's to account for, and is counted nowhere else.
 *
 * @param {{
 *   removed: import("../lib/store/removed.js").Removal[],
 *   articles: import("../lib/store/articles-file.js").FileArticle[],
 *   books: import("../lib/store/books-file.js").FileBook[],
 *   highlights: import("../lib/store/marks-copy.js").CopyDoc[],
 * }} file the file's deletions and documents
 * @returns {Promise<(Pick<import("../lib/store/removed.js").RemovalPlan, "toRecord" | "leftOut"> & {
 *   documents: import("../lib/store/removed.js").RemovalPlan["toDelete"],
 *   staying: import("../lib/store/removed.js").RemovalPlan["outlived"],
 *   marks: import("../lib/store/removed.js").RemovalPlan["toDelete"],
 *   leftOutDocuments: number,
 *   leftOutMarks: number,
 *   filedKeys: Map<string, string>,
 *   markKeys: Map<import("../lib/reader/marks.js").Mark, string>,
 * }) | null>} the documents and the highlights to delete here, the documents deleted there that
 *   stay because they were used here since (D368), what stays out of the file's, and the keys: of
 *   the file's documents by address or id, of its highlights by the record itself
 */
async function removalsOf({ removed, ...parts }) {
  // The phrases' rows ride in the same entry and are the vocabulary's
  // (`phraseRemovalsOf`): recorded here they would stand in the wrong store.
  const file = { ...parts, removed: removed.filter((row) => row.kind !== RemovedKind.PHRASE) };
  const mine = await listRemoved();
  if (file.removed.length === 0 && mine.length === 0) return null;
  /** @type {Map<string, string>} */
  const filedKeys = new Map();
  /** @type {import("../lib/store/removed.js").FiledDoc[]} */
  const filed = [];
  for (const article of file.articles) {
    const key = await removalKey(RemovedKind.ARTICLE, articleIdentity(article.url));
    filedKeys.set(article.url, key);
    filed.push({ key, born: lastBorn({ created: article.savedAt, changed: article.changed }) });
  }
  for (const book of file.books) {
    const key = await removalKey(RemovedKind.BOOK, bookIdentity(book.meta));
    filedKeys.set(book.meta.id, key);
    filed.push({ key, born: lastBorn({ created: book.meta.addedAt, changed: book.meta.changed }) });
  }
  // The file's highlights: an article's beside it and in the highlights'
  // own entry - the same highlight, so the same key.
  const ofMarks = [...file.removed, ...mine].some((row) => row.kind === RemovedKind.MARK);
  /** @type {Map<import("../lib/reader/marks.js").Mark, string>} */
  const markKeys = new Map();
  /** @type {Map<string, string>} the file's highlights' keys to their document's */
  const markDocs = new Map();
  if (ofMarks) {
    const filedDocs = [
      ...file.articles.map((article) => ({
        kind: RemovedKind.ARTICLE,
        identity: articleIdentity(article.url),
        marks: article.marks ?? [],
      })),
      ...file.highlights.map((doc) =>
        doc.kind === "book"
          ? { kind: RemovedKind.BOOK, identity: bookIdentity({ title: doc.title, author: doc.author }), marks: doc.marks }
          : { kind: RemovedKind.ARTICLE, identity: articleIdentity(doc.url), marks: doc.marks },
      ),
    ];
    for (const doc of filedDocs) {
      const docKey = await removalKey(doc.kind, doc.identity);
      for (const mark of doc.marks) {
        const key = await removalKey(RemovedKind.MARK, markIdentity(doc.identity, mark));
        markKeys.set(mark, key);
        markDocs.set(key, docKey);
        filed.push({ key, born: lastBorn({ created: mark.createdAt, changed: mark.changed }) });
      }
    }
  }
  /** @type {import("../lib/store/removed.js").HeldDoc[]} */
  const held = [];
  if (file.removed.length > 0) {
    const named = new Set(file.removed.map((row) => row.key));
    const [metas, shelf, positions, standing] = await Promise.all([
      listArticles(),
      listBooks(),
      allPositions(),
      allMarksRows(),
    ]);
    /** @param {import("../lib/reader/position.js").ReadingPosition | undefined} place */
    const placeAt = (place) => (place === undefined ? undefined : placeMovedAt(place));
    /**
     * @param {string} docId
     * @param {{ readAt: number | null, changed?: import("../lib/store/changed.js").Changed }} row
     * @param {number} created
     */
    const touchedOf = (docId, row, created) =>
      lastTouched({
        created,
        readAt: row.readAt,
        changed: row.changed,
        positionAt: placeAt(positions.get(docId)),
        marks: standing.marks.get(docId),
        noteAt: standing.noteMoments.get(docId),
      });
    /**
     * @param {string} docId
     * @param {string} identity
     * @param {string} within the document's title
     */
    const holdMarks = async (docId, identity, within) => {
      if (!file.removed.some((row) => row.kind === RemovedKind.MARK)) return;
      for (const mark of standing.marks.get(docId) ?? []) {
        const key = await removalKey(RemovedKind.MARK, markIdentity(identity, mark));
        if (!named.has(key)) continue;
        const touched = lastTouched({ created: mark.createdAt, changed: mark.changed });
        held.push({ key, docId, kind: "mark", title: mark.text, within, touched, mark });
      }
    };
    for (const meta of metas) {
      const { title, hostname } = articleEntry(meta, null);
      await holdMarks(meta.url, articleIdentity(meta.url), title);
      const key = await removalKey(RemovedKind.ARTICLE, articleIdentity(meta.url));
      if (!named.has(key)) continue;
      held.push({ key, docId: meta.url, kind: "article", title, hostname, touched: touchedOf(meta.url, meta, meta.savedAt) });
    }
    for (const book of shelf) {
      const { title, hostname } = bookEntry(book, null);
      await holdMarks(book.id, bookIdentity(book), title);
      const key = await removalKey(RemovedKind.BOOK, bookIdentity(book));
      if (!named.has(key)) continue;
      held.push({ key, docId: book.id, kind: "book", title, hostname, touched: touchedOf(book.id, book, book.addedAt) });
    }
  }
  const plan = removalPlan({ removed: file.removed, docs: filed }, { removed: mine, docs: held }, Date.now());
  const documents = plan.toDelete.filter((doc) => doc.kind !== "mark");
  const going = new Set(documents.map((doc) => doc.docId));
  const marks = plan.toDelete.filter((doc) => doc.kind === "mark" && !going.has(doc.docId));
  const outMarks = [...plan.leftOut].filter((key) => markDocs.has(key));
  return {
    toRecord: plan.toRecord,
    leftOut: plan.leftOut,
    documents,
    staying: plan.outlived.filter((doc) => doc.kind !== "mark"),
    marks,
    leftOutDocuments: plan.leftOut.size - outMarks.length,
    leftOutMarks: outMarks.filter((key) => !plan.leftOut.has(markDocs.get(key) ?? "")).length,
    filedKeys,
    markKeys,
  };
}

/**
 * The file's deletions of saved phrases laid against the vocabulary here,
 * and the deletions made here against the file's phrases (D361), by the
 * rules of the documents - or nothing when neither side deleted a phrase
 * for good. A phrase here is weighed by when it was saved, marked learned
 * or changed: its counts are not dated and keep nothing.
 *
 * @param {{ removed: import("../lib/store/removed.js").Removal[], rows: import("../lib/protocol.js").RestoreRow[] }} file
 * @returns {Promise<{
 *   leaving: { key: string, phrase: import("../lib/store/phrase.js").Phrase }[],
 *   leftOut: Set<string>,
 *   toRecord: import("../lib/store/removed.js").Removal[],
 *   rowKeys: Map<import("../lib/protocol.js").RestoreRow, string>,
 * } | null>} the phrases to delete here, the keys of the file's that stay out, the deletions to
 *   remember, and the key of each of the file's rows
 */
async function phraseRemovalsOf(file) {
  const theirs = file.removed.filter((row) => row.kind === RemovedKind.PHRASE);
  const mine = await listRemovedPhrases();
  if (theirs.length === 0 && mine.length === 0) return null;
  /** @param {{ langFrom: string, langTo: string, normalized: string }} phrase */
  const keyOf = (phrase) => removalKey(RemovedKind.PHRASE, phraseIdentity(phrase));
  const filedKeys = await Promise.all(
    file.rows.map(({ langFrom, langTo, text }) => keyOf({ langFrom, langTo, normalized: normalize(text) })),
  );
  const rowKeys = new Map(file.rows.map((row, at) => [row, filedKeys[at] ?? ""]));
  const filed = file.rows.map((row, at) => ({
    key: filedKeys[at] ?? "",
    born: lastBorn({ created: row.createdAt ?? 0, changed: row.changed }),
  }));
  const phrases = theirs.length === 0 ? [] : await allPhrases();
  const heldKeys = await Promise.all(phrases.map(keyOf));
  const byId = new Map(phrases.map((phrase) => [phrase.id, phrase]));
  /** @type {import("../lib/store/removed.js").HeldDoc[]} */
  const held = phrases.map((phrase, at) => ({
    key: heldKeys[at] ?? "",
    docId: phrase.id,
    kind: "phrase",
    title: phrase.phrase,
    touched: Math.max(
      phrase.learnedAt ?? 0,
      lastTouched({ created: phrase.createdAt, changed: phrase.changed }),
    ),
  }));
  const plan = removalPlan({ removed: theirs, docs: filed }, { removed: mine, docs: held }, Date.now());
  const leaving = plan.toDelete.flatMap(({ key, docId }) => {
    const phrase = byId.get(docId);
    return phrase === undefined ? [] : [{ key, phrase }];
  });
  return { leaving, leftOut: plan.leftOut, toRecord: plan.toRecord, rowKeys };
}

/**
 * The highlights a file deletes, taken out of their documents here (D360),
 * a document at a time. Read fresh and matched by the key the plan matched
 * them by - the moment and the words - so a list another tab changed since
 * the plan loses these and nothing else. Written without a moment: what is
 * remembered of each deletion is the file's row, not this press.
 *
 * @param {import("../lib/store/removed.js").HeldDoc[]} leaving
 */
async function deleteMarksHere(leaving) {
  /** @type {Map<string, Set<string>>} */
  const byDoc = new Map();
  for (const { docId, mark } of leaving) {
    if (mark === undefined) continue;
    byDoc.set(docId, (byDoc.get(docId) ?? new Set()).add(markIdentity("", mark)));
  }
  for (const [docId, gone] of byDoc) {
    const standing = await getMarks(docId);
    const kept = standing.filter((mark) => !gone.has(markIdentity("", mark)));
    if (kept.length !== standing.length) await putMarks(docId, kept);
  }
}

/**
 * The highlights of the document on screen, read again once an import or a
 * download has written some (D370). This page writes a document's highlights
 * whole, from the list it holds: one drawn over the list read at the opening
 * would take the new ones out again and remember them as deleted here, for
 * the next sending to delete on the other device as well.
 */
async function rereadMarks() {
  const target = shown;
  if (target === null) return;
  const marks = await getMarks(target.url).catch(() => null);
  if (marks === null || shown !== target || JSON.stringify(marks) === JSON.stringify(docMarks)) return;
  deselectMark();
  docMarks = marks;
  repaintMarks();
}

/** How much of a highlight's words names it in a list. */
const FIRST_WORDS = 80;

/**
 * A highlight's words short enough to name it by, on one line: whole when
 * they are, cut at a word otherwise.
 *
 * @param {string} text
 * @returns {string}
 */
function firstWords(text) {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= FIRST_WORDS) return line;
  const cut = line.slice(0, FIRST_WORDS);
  const space = cut.lastIndexOf(" ");
  return `${space > FIRST_WORDS / 2 ? cut.slice(0, space) : cut}...`;
}

/**
 * A list inside one of the offer's lines (D371), or nothing when there is
 * nothing in it: a file whose articles are all here names none.
 *
 * @param {import("./offer-lists.js").OfferRow[]} rows
 * @param {string} name what the dialog with the whole of it is called
 * @returns {HTMLUListElement[]}
 */
function offerList(rows, name) {
  if (rows.length === 0) return [];
  const list = document.createElement("ul");
  list.className = "import-sample";
  list.append(...offerLists.items(rows, name));
  return [list];
}

/**
 * Documents the frame asks about, each with what it is (D369): an article's
 * site, a book's author and the word, as on its row in the reading list. A
 * page about a book is titled like the book, and the title alone does not
 * say which of the two goes.
 *
 * @param {import("../lib/store/removed.js").HeldDoc[]} documents
 * @returns {import("./offer-lists.js").OfferRow[]}
 */
function documentRows(documents) {
  return byTitle(documents.map(({ kind, title, hostname = "" }) => ({ title, facts: originFacts({ kind, hostname }) })));
}

/**
 * @param {{ title: string, hostname: string }[]} articles
 * @returns {import("./offer-lists.js").OfferRow[]}
 */
function articleRows(articles) {
  return byTitle(articles.map(({ title, hostname }) => ({ title, facts: originFacts({ kind: "article", hostname }) })));
}

/**
 * The planned places for articles, told apart by the one thing the plan
 * cannot see: whether the text stored here is the file's. A place counts
 * paragraphs, and in another text - the same address saved on each device
 * on its own - the same number is another paragraph; such a place stays in
 * the file. Each article is read whole for the comparison, one at a time,
 * and only those the plan named: the ones where the file's place is the
 * later.
 *
 * @param {import("../lib/store/progress-file.js").ProgressPlan["articlePlaces"]} places
 * @returns {Promise<{ same: import("../lib/store/progress-file.js").ProgressPlan["articlePlaces"], differing: number }>}
 */
async function placesInSameText(places) {
  /** @type {import("../lib/store/progress-file.js").ProgressPlan["articlePlaces"]} */
  const same = [];
  let differing = 0;
  for (const place of places) {
    // No text in the copy to compare: the plan has matched the saving (D365).
    const here = place.content === "" ? null : await getArticle(place.url);
    if (place.content === "") same.push(place);
    else if (here !== null && here.content === place.content) same.push(place);
    else differing += 1;
  }
  return { same, differing };
}

/**
 * The file's reading progress written into the documents already here
 * (D311): the plan made against the library as it stands at the press
 * (`progressPlan`), then each part through the writer it always had - a
 * place through `putPosition`, a read mark through the list's own toggles -
 * so the list's copy follows as it follows any reading. An article's place
 * is written only where the file's text is the text stored here
 * (`placesInSameText`). A document counts once however much of it moved.
 *
 * The file's tags are taken the same way (D333), through the writers the
 * Tags window has, and its titles through the writers the title's dialog
 * has (D356) - each counted on its own: a tag or a title is not reading
 * progress, and the report says each in its own sentence. What the file
 * changed later than this device did is written with the file's own moment
 * for it, so the row goes on saying when the reader made the change, not
 * when the file was read.
 *
 * @param {import("../lib/store/articles-file.js").FileArticle[]} articles the file's
 * @param {import("../lib/store/progress-file.js").BookProgress[]} books the file's
 * @returns {Promise<{ documents: number, kept: number, tagged: number, titled: number }>} how many
 *   documents took a place or a read mark, how many kept their place because their text is not
 *   the file's, how many took tags and how many took a title
 */
async function takeProgress(articles, books) {
  const [metas, shelf, positions] = await Promise.all([listArticles(), listBooks(), allPositions()]);
  const plan = progressPlan({ articles, books }, { articles: metas, books: shelf, positions }, Date.now());
  const moved = new Set();
  const { same, differing } = await placesInSameText(plan.articlePlaces);
  const kept = plan.recut + differing;
  for (const { url, position } of same) {
    await putPosition(position);
    moved.add(url);
  }
  for (const position of plan.bookPlaces) {
    await putPosition(position);
    moved.add(position.docId);
  }
  for (const { url, readAt, at } of plan.articlesRead) {
    if ((await setReadAt(url, readAt, at)) !== null) moved.add(url);
  }
  for (const { id, readAt, at } of plan.booksRead) {
    if ((await setBookReadAt(id, readAt, at)) !== null) moved.add(id);
  }
  let tagged = 0;
  for (const { url, tags, at } of plan.articleTags) {
    if ((await setArticleTags(url, tags, at)) !== null) tagged += 1;
  }
  for (const { id, tags, at } of plan.bookTags) {
    if ((await setBookTags(id, tags, at)) !== null) tagged += 1;
  }
  let titled = 0;
  for (const { url, title, at } of plan.articleTitles) {
    if ((await setArticleTitle(url, title, at)) !== null) titled += 1;
  }
  for (const { id, title, at } of plan.bookTitles) {
    if ((await setBookTitle(id, title, at)) !== null) titled += 1;
  }
  return { documents: moved.size, kept, tagged, titled };
}

/**
 * The articles' stage on the meter, and the step `importArticles` calls:
 * twice for an article - written, then copied - so the line counts an
 * article once both are done.
 *
 * @param {import("../lib/reader/import-progress.js").ProgressMeter} meter
 * @param {number} adding the articles the import will add
 * @param {number} units the stage's share of the bar
 * @returns {() => void}
 */
function articlesStage(meter, adding, units) {
  let steps = 0;
  meter.stage(
    () =>
      t("reader_import_progress_articles", [
        Math.min(adding, Math.floor(steps / 2)).toLocaleString(),
        adding.toLocaleString(),
      ]),
    units,
  );
  return () => {
    steps += 1;
    meter.step();
  };
}

/**
 * The import's report, in the place of its offer: the frame closes and the
 * line under it speaks. The frame is tall - a list of parts and a sample of
 * titles over the buttons - so when it closes, the line may end up above
 * what the screen shows; it is brought back into view, or the import would
 * end the way it used to run: with nothing said where the reader looks.
 *
 * @param {string} text
 */
function reportImport(text) {
  transferStatus(text);
  closeImportOffer();
  transferLine?.scrollIntoView({ block: "nearest" });
}

/**
 * The books of a backup written into the library (D218), one at a time,
 * each the way an import from its .epub writes it: the segments first,
 * the pictures as the file holds them under the indexes the segments
 * name, the row last (`putBook` - the write that makes the book exist,
 * and copies it), then where the reader stopped - only with a book
 * actually added, as an article's position comes only with the article.
 * The row's account of its pictures is written from the rows that
 * actually came out of the archive. A book whose text will not read, or
 * whose parts are not the number the row promises, is left out and
 * counted; a write cut short leaves nothing behind (`deleteBook` takes
 * what a failure wrote, the orphan sweep covers the rest).
 *
 *
 * The meter's stage is the books': the line says which book is being
 * written, the bar steps per part, per picture and once for the row. A
 * book left out, or cut short, gives the bar the rest of its share, so
 * the books after it start where they were planned to.
 *
 * @param {import("../lib/store/books-file.js").FileBook[]} books the ones the plan adds
 * @param {Uint8Array} bytes the whole archive
 * @param {import("../lib/reader/import-progress.js").ProgressMeter} meter
 * @returns {Promise<{ added: number, unreadable: number }>}
 */
async function importBooks(books, bytes, meter) {
  const read = await entryReader(bytes);
  let added = 0;
  let unreadable = 0;
  let at = 0;
  /** @param {import("../lib/store/books-file.js").FileBook} book */
  const unitsOf = (book) => bookUnits({ parts: book.meta.segmentCount, pictures: (book.pictures ?? []).length });
  meter.stage(
    () => t("reader_import_progress_books", [at.toLocaleString(), books.length.toLocaleString()]),
    books.reduce((sum, book) => sum + unitsOf(book), 0),
  );
  for (const book of books) {
    // The line names the book before its text is read: the read and the
    // parse are one long stretch without a frame.
    at += 1;
    meter.refresh();
    await nextPaint();
    const planned = unitsOf(book);
    let spent = 0;
    const step = () => {
      spent += 1;
      meter.step();
    };
    const id = book.meta.id;
    const text = read(book.text, MAX_BOOK_TEXT_BYTES);
    const segments = text === null ? null : fromBookText(new TextDecoder().decode(text), id);
    if (segments === null || segments.length !== book.meta.segmentCount) {
      unreadable += 1;
      meter.step(planned);
      continue;
    }
    const rowsOf = () => bookPictureRows(id, book.pictures ?? [], (name) => read(name, MAX_DOWNLOAD_BYTES));
    if (await writeBook(book, segments, rowsOf, step)) added += 1;
    else unreadable += 1;
    meter.step(Math.max(0, planned - spent));
  }
  return { added, unreadable };
}

/**
 * One book out of a copy into the library: the parts, the pictures, the row
 * that makes it exist, and the place - or nothing of it.
 *
 * @param {import("../lib/store/books-file.js").FileBook} book
 * @param {import("../lib/store/book.js").StoredSegment[]} segments
 * @param {() => import("../lib/reader/pictures.js").PictureRow[]} rowsOf its pictures, asked for once the parts are written
 * @param {() => void} [step] a part or a picture has been written
 * @returns {Promise<boolean>}
 */
async function writeBook(book, segments, rowsOf, step = () => undefined) {
  const id = book.meta.id;
  try {
    for (const [index, segment] of segments.entries()) {
      await putBookSegment({ bookId: id, index, ...segment });
      step();
    }
    const rows = rowsOf();
    for (const row of rows) {
      await putBookPicture(row);
      step();
    }
    const summary = picturesSummary(rows);
    const { pictures: claimed, ...meta } = book.meta;
    void claimed;
    await putBook(summary.count === 0 ? meta : { ...meta, pictures: summary });
    if (book.position !== undefined) await putPosition(book.position);
    return true;
  } catch (error) {
    console.warn("re/read: a book of the copy could not be written", error);
    await deleteBook(id).catch(() => undefined);
    return false;
  }
}

/**
 * The pictures of a `.zip` backup (D145), for the articles just added and
 * no other - an article already saved keeps its copy whole - read out of
 * the archive one entry at a time and written one row at a time, the way a
 * save writes them.
 *
 *
 * The meter's stage is the pictures', counted from the articles actually
 * added: a step per picture written, and a picture the archive names but
 * does not give is stepped over, so the line still ends on its total.
 *
 * @param {NonNullable<typeof pendingImport>["pictures"]} pictures
 * @param {string[]} urls the addresses actually added
 * @param {import("../lib/reader/import-progress.js").ProgressMeter} meter
 * @returns {Promise<{ count: number, bytes: number }>}
 */
async function writePictures(pictures, urls, meter) {
  let pictured = { count: 0, bytes: 0 };
  if (pictures === undefined) return pictured;
  const named = pictureCount(pictures.refs, urls);
  if (named === 0) return pictured;
  let seen = 0;
  meter.stage(
    () => t("reader_import_progress_pictures", [seen.toLocaleString(), named.toLocaleString()]),
    named,
  );
  await nextPaint();
  const read = await entryReader(pictures.bytes);
  for (const url of urls) {
    const refs = pictures.refs.get(url);
    if (refs === undefined) continue;
    const rows = archivePictures(url, refs, (name) => read(name, MAX_DOWNLOAD_BYTES));
    for (const row of rows) {
      await putPicture(row);
      seen += 1;
      meter.step();
    }
    const missing = refs.length - rows.length;
    if (missing > 0) {
      seen += missing;
      meter.step(missing);
    }
    if (rows.length === 0) continue;
    const summary = picturesSummary(rows);
    await setPictures(url, summary);
    pictured = { count: pictured.count + summary.count, bytes: pictured.bytes + summary.bytes };
  }
  return pictured;
}

async function runImport() {
  if (pendingImport === null || importRun === null || importBusy) return;
  const offered = pendingImport;
  setImportBusy(true);
  transferStatus("");
  try {
    // Answered and counted the way the backup's press is (`runBackup`).
    await nextPaint();
    const adding = importPlan((await listArticles()).map((meta) => meta.url), offered.articles).toAdd;
    const units = importUnits({
      articles: adding.length,
      pictures:
        offered.pictures === undefined
          ? 0
          : pictureCount(offered.pictures.refs, adding.map((article) => article.url)),
      books: [],
      phrases: 0,
      highlights: 0,
    });
    const meter = progressMeter(units.total, paintImportProgress);
    const onArticle = adding.length > 0 ? articlesStage(meter, adding.length, units.articles) : undefined;
    await nextPaint();
    const report = await importArticles(offered.articles, onArticle);

    const pictured = await writePictures(offered.pictures, report.urls, meter);

    // "Added 12, skipped 3" is the whole reason to trust an import that
    // says nothing else - the same report the phrase import gives.
    const sentences = [plural(report.added, "reader_import_added")];
    if (report.skipped > 0) sentences.push(plural(report.skipped, "reader_import_skipped"));
    if (offered.invalid > 0) sentences.push(plural(offered.invalid, "reader_import_unreadable"));
    if (pictured.count > 0) {
      sentences.push(plural(pictured.count, "reader_import_pictures_added", [megabytes(pictured.bytes)]));
    }
    reportImport(sentences.join(" "));
    await refreshLibrary();
    void refreshBackupLine();
  } catch {
    // The offer stays open: an error must not eat the file the reader
    // already picked and read.
    transferStatus(t("reader_list_write_failed"), "error");
  } finally {
    setImportBusy(false);
  }
  cloudCopy.sendByItself();
}

/**
 * The action rows around the article - the bar above it and the finishing
 * acts under its last line - drawn from what the database says right now,
 * along with the chrome's way back to the list (D102), which stands in every
 * article view. Whether this address is in the list decides everything on
 * them, and the door it came through decides nothing (D185): a page in the
 * list offers Delete and the read mark whether it was opened from the list
 * or from a live tab, and a live page not in the list offers Save. The
 * toggle that used to stand over a saved live page - "In the reading list",
 * a second press taking the copy out in one go - read as a state, not an
 * act, and nobody looked under it for Delete (Michał's report, 2026-09-05).
 * One function dresses all of it, so the rows cannot disagree.
 */
async function refreshActions() {
  if (actions === null) return;
  const target = shown;
  if (target === null) {
    actions.hidden = true;
    if (actionsEnd !== null) actionsEnd.hidden = true;
    if (toLibraryButton !== null) toLibraryButton.hidden = true;
    if (navPictures !== null) navPictures.hidden = true;
    if (navPicturesHint !== null) navPicturesHint.hidden = true;
    if (navGallery !== null) navGallery.hidden = true;
    if (picturesOffer !== null) picturesOffer.hidden = true;
    if (navExportEpub !== null) navExportEpub.hidden = true;
    if (navExportMarkdown !== null) navExportMarkdown.hidden = true;
    if (navMarkRead !== null) navMarkRead.hidden = true;
    if (navDelete !== null) navDelete.hidden = true;
    if (navNote !== null) navNote.hidden = true;
    if (navTitle !== null) navTitle.hidden = true;
    if (navTags !== null) navTags.hidden = true;
    if (docTagsLine !== null) docTagsLine.hidden = true;
    if (docNoteLine !== null) docNoteLine.hidden = true;
    return;
  }

  // The database row behind the view - an article's meta or a book's, both
  // answering the two questions asked here: is it kept, and is it read -
  // and, in the same round trip, the reader's note on the document (D282):
  // the row's own kind of fact, read whenever the row is, so the menu's
  // word about it (Add or Edit) is never a refresh behind another tab.
  const [row, note] = await Promise.all([
    target.origin === "book"
      ? getBook(target.url).catch(() => null)
      : getArticleMeta(target.url).catch(() => null),
    getDocNote(target.url).catch(() => undefined),
  ]);
  if (shown !== target) return;
  docNote = note;
  docTitle = row?.title ?? "";
  docOriginalTitle = row?.originalTitle;
  docTags = row?.tags ?? [];
  docKept = row !== null;

  const book = target.origin === "book";
  // A book opens on its acts once, at its beginning, and closes on the acts
  // of finishing once, under its last line (D270, `bookFrame`): between them
  // there is text, and no stretch of it begins or ends with a row of buttons
  // - least of all read by pages, where such a row would stand at the head of
  // a page in the middle of a chapter. An article is its own beginning and
  // its own end.
  const frame = book
    ? bookFrame({ index: target.segmentIndex, count: target.segmentCount })
    : { head: true, ending: true };

  // Save is an offer to a live page the list does not have yet - a plain
  // verb, one press; the copy it writes is undone by Delete, not by a second
  // press here.
  const offerSave = target.origin === "live" && row === null;
  if (keepButton !== null) {
    keepButton.hidden = !offerSave;
    keepButton.textContent = t("reader_save");
  }

  // The box over the title holds that one offer (D341): over a document the
  // list holds it has nothing to say, and takes no room before the title.
  actions.hidden = !frame.head || !offerSave;
  if (actionsEnd !== null) actionsEnd.hidden = !frame.ending;
  if (toLibraryButton !== null) toLibraryButton.hidden = false;
  if (toLibraryEndButton !== null) toLibraryEndButton.hidden = false;

  // The acts under the text stand only where the document finishes: under
  // an article's last line, and under a book's last one.
  const lastPart = frame.ending;

  // Delete stands under the last line of everything that lives only in this
  // database - a saved article, whichever door it came through, and a book
  // - as the other way of being done with a document (D185).
  if (removeEndButton !== null) {
    removeEndButton.hidden = row === null || !lastPart;
    removeEndButton.removeAttribute("data-armed");
    removeEndButton.style.removeProperty("min-width");
    // The rows' pair of words: one visible verb, the act with its title as
    // the accessible name - a bare "Delete" names nothing over a whole page.
    removeEndButton.textContent = t("action_delete");
    removeEndButton.setAttribute("aria-label", t("reader_delete_aria", deleteTitle(removeEndButton)));
  }

  const read = row !== null && row.readAt !== null;
  // The read mark belongs to the whole document, and over a book the words
  // must say so: a bare "Mark as read" at part 3 of 32 left open whether the
  // part or the book was being marked (Michał's report, 2026-08-16) - it was
  // always the book.
  const label = book
    ? (read ? t("reader_book_marked_read") : t("reader_mark_book_read"))
    : (read ? t("reader_marked_read") : t("reader_mark_read"));
  if (markReadEndButton !== null) {
    markReadEndButton.hidden = row === null || !lastPart;
    markReadEndButton.textContent = label;
    markReadEndButton.setAttribute("aria-pressed", String(read));
  }

  // The same two acts in the menu (D272), over every document the list
  // holds and wherever in it the reading stands: the row under a book's
  // text shows only at its end (D270), and the middle of a long article is
  // a long scroll from it. Drawn here with the row they repeat, so the two
  // places cannot disagree.
  if (navMarkRead !== null) {
    navMarkRead.hidden = row === null;
    if (navMarkReadLabel !== null) navMarkReadLabel.textContent = label;
    navMarkRead.setAttribute("aria-pressed", String(read));
  }
  if (navDelete !== null) {
    navDelete.hidden = row === null;
    navDelete.removeAttribute("data-armed");
    navDelete.textContent = t("reader_menu_delete");
    navDelete.removeAttribute("aria-label");
  }
  // The note row (D282) over every document the list holds, like the two
  // acts above it: a page not saved yet has no row for a note to live on.
  if (navNote !== null) navNote.hidden = row === null;
  // The rename row (D307) on the same terms: the title it changes is the
  // row's, and a page not saved yet has none.
  if (navTitle !== null) navTitle.hidden = row === null;
  // The tags row (D331) on the same terms: a tag lives on the document's
  // row, and a page not saved yet has none.
  if (navTags !== null) navTags.hidden = row === null;
  dressDocNote();
  dressDocTags();

  refreshPicturesRow(target, row);
  // The word about pictures, while it is owed an answer (D321): said here,
  // where the count of the document's pictures has just been drawn - and
  // before an opening lands on the reading position.
  offerPicturesWord();
  refreshExportRows(target, row);
}

/**
 * The note as it stands, said in its two places: the menu row's words
 * (D282) - Add where none does, Edit where one does, the highlight bar's own
 * two labels, so the state is read off the row before it is pressed - and
 * the line under the title (D284), the note itself. The note is the
 * reader's own text and enters as textContent.
 *
 * Since D336 the line stands over every document the list holds, the tags
 * line's way (D334, `dressDocTags`): one without a note has the way to it
 * there, in a word after the line's name, and one with a note the icon
 * beside it - never both, and the focus follows the press that took the
 * other's place. The line's name stands only with the word: a written
 * note is known by its hairline, and the name before it would take the
 * note's width on a phone. A note left on a page the list no longer holds
 * is still shown, as it always was.
 */
function dressDocNote() {
  if (navNote !== null) {
    navNote.textContent = docNote === undefined ? t("reader_doc_note_add") : t("reader_doc_note_edit");
  }
  const none = docNote === undefined;
  const held = document.activeElement;
  if (docNoteLine !== null) docNoteLine.hidden = none && !docKept;
  if (docNoteLabel !== null) docNoteLabel.hidden = !none;
  if (docNoteAdd !== null) docNoteAdd.hidden = !none;
  if (docNoteEdit !== null) docNoteEdit.hidden = none;
  if (held !== null && held === docNoteAdd && !none) docNoteEdit?.focus({ preventScroll: true });
  if (held !== null && held === docNoteEdit && none) docNoteAdd?.focus({ preventScroll: true });
  if (docNoteText !== null) docNoteText.textContent = docNote ?? "";
}

/**
 * The menu's note row pressed (D282), or the act beside the note under the
 * title (D284): the note dialog over the document's title - no quote and no
 * ink, the title is what the note is about - with the note as it stands in
 * the box. The menu closes first, as under every row that opens a room of
 * its own; pressed from the line it was closed already.
 */
function onDocNotePress() {
  const target = shown;
  if (target === null) return;
  setPanel(menuButton, menuPanel, false);
  openNoteDialog({ text: docTitle, note: docNote }, (text) => void applyDocNote(target, text));
}

/**
 * The note landing on the document on screen (D282): the row's word changed
 * first, the note written, the word taken back with the notice if the write
 * does not land - a mark's note's own manner (`applyNoteInDoc`). When the
 * view moved while the dialog stood, the edit still lands on the document
 * it was written under: the row is keyed by the document, not by the view.
 *
 * @param {NonNullable<typeof shown>} target
 * @param {string} text
 */
async function applyDocNote(target, text) {
  const next = asNote(text);
  // The press is the moment of the change (D358); the store keeps it only
  // when the note really changes.
  const at = Date.now();
  if (shown !== target) {
    try {
      await putDocNote(target.url, text, at);
    } catch {
      showNotice(t("reader_list_write_failed"));
    }
    return;
  }
  if (next === docNote) return;
  const before = docNote;
  docNote = next;
  dressDocNote();
  try {
    await putDocNote(target.url, text, at);
  } catch {
    if (shown !== target) return;
    docNote = before;
    dressDocNote();
    showNotice(t("reader_list_write_failed"));
  }
}

/**
 * The note act on a document's highlights page (D282): the dialog over the
 * document's title with its note, the write to the row, and the page
 * refreshed either way - the note under the caption must show what was
 * written, and a note emptied must stop being shown.
 */
function onMarksDocNotePress() {
  const target = marksShown;
  const doc = marksScopeDoc;
  if (target === null || target.scope === null || doc === undefined) return;
  const scope = target.scope;
  openNoteDialog({ text: doc.title, note: doc.note }, (text) => {
    void (async () => {
      try {
        await putDocNote(scope, text, Date.now());
      } catch {
        showNotice(t("reader_list_write_failed"));
      }
      if (marksShown !== null) await refreshMarks();
    })();
  });
}

/**
 * The document the rename dialog stands over (D307), while it stands - the
 * one the title lands on, even if the view moved meanwhile: the row is
 * keyed by the document, not by the view. Null while the dialog is down.
 * The type is spelled out: a type query at the top level would read the
 * view's type as narrowed there, where it is still null.
 *
 * @type {{ origin: "live" | "saved", url: string }
 *   | { origin: "book", url: string, segmentIndex: number, segmentCount: number }
 *   | null}
 */
let titleTarget = null;

/**
 * The document's tags under its title (D331): each written out with its
 * sign, in a box of its own so the line breaks between two tags. The names
 * are the reader's own words, or came out of a file, and enter as
 * textContent.
 *
 * Since D334 the line stands over every document the list holds: one
 * without tags has the way to its first tag there, in words, and one with
 * tags the icon beside the names - never both. The press that opened the
 * dialog is given the focus back when the dialog closes, and is gone a
 * moment later if the save put the first tag on, or took the last one off:
 * the focus then goes to the press that took its place, instead of being
 * left on the page's body.
 */
function dressDocTags() {
  const none = docTags.length === 0;
  const held = document.activeElement;
  if (docTagsLine !== null) docTagsLine.hidden = !docKept;
  if (docTagsAdd !== null) docTagsAdd.hidden = !none;
  if (docTagsEdit !== null) docTagsEdit.hidden = none;
  if (held !== null && held === docTagsAdd && !none) docTagsEdit?.focus({ preventScroll: true });
  if (held !== null && held === docTagsEdit && none) docTagsAdd?.focus({ preventScroll: true });
  if (docTagsText === null) return;
  docTagsText.replaceChildren(
    ...docTags.map((name) => {
      const tag = document.createElement("span");
      tag.className = "doc-tag";
      tag.textContent = tagLabel(name);
      return tag;
    }),
  );
}

/**
 * The menu's tags row pressed (D331), or the act beside the tags under the
 * title: the tags dialog over the document on screen, with the tags of the
 * whole reading list to offer from, the most worn first - read off the
 * light rows of both kinds of document, the two reads the list itself
 * makes. The document's
 * own tags are taken from the same read and not from what this page has
 * held since it opened the document: another tab may have changed them,
 * and Save writes the whole set. The menu closes first, as under every row
 * that opens a room of its own.
 */
async function onTagsPress() {
  const target = shown;
  if (target === null) return;
  setPanel(menuButton, menuPanel, false);
  // A list that cannot be read is not a reason to keep the dialog shut: the
  // document's own tags are at hand, and a new one can still be typed.
  /** @type {string[]} */
  let all;
  try {
    const [metas, books] = await Promise.all([listArticles(), listBooks()]);
    all = commonTags(
      [...metas, ...books].map((row) => row.tags),
      uiLocale(),
    );
    const row =
      target.origin === "book"
        ? books.find((book) => book.id === target.url)
        : metas.find((meta) => meta.url === target.url);
    if (shown === target && row !== undefined && !sameTags(docTags, row.tags ?? [])) {
      docTags = row.tags ?? [];
      dressDocTags();
    }
  } catch {
    all = [...docTags];
  }
  if (shown !== target) return;
  openTagsDialog({
    title: docTitle,
    tags: docTags,
    all,
    save: (tags) => void applyTags(target, tags),
  });
}

/**
 * The tags landing on the document (D331): written first and shown after,
 * from the row as the write left it, like a title. The notice when the
 * write does not land.
 *
 * @param {NonNullable<typeof shown>} target
 * @param {readonly string[]} tags
 */
async function applyTags(target, tags) {
  /** @type {{ tags?: string[] } | null} */
  let row;
  try {
    const at = Date.now();
    row = target.origin === "book" ? await setBookTags(target.url, tags, at) : await setArticleTags(target.url, tags, at);
  } catch {
    showNotice(t("reader_list_write_failed"));
    return;
  }
  if (row === null || shown !== target) return;
  await refreshActions();
}

/**
 * The rename row pressed (D307): the dialog over the document on screen,
 * the field holding the title as it stands, selected - typing replaces it,
 * an arrow key keeps it to be corrected - and, while the reader's own
 * title stands, the name the document came with under the field, with the
 * way back beside it. The menu closes first, as under the note row.
 */
function onTitlePress() {
  const target = shown;
  if (target === null || titleDialog === null || titleField === null) return;
  setPanel(menuButton, menuPanel, false);
  titleTarget = target;
  titleField.value = docTitle;
  if (titleOriginal !== null) titleOriginal.hidden = docOriginalTitle === undefined;
  // The name came off a page or out of a file: it enters as text.
  if (titleOriginalText !== null) {
    titleOriginalText.textContent = docOriginalTitle === undefined ? "" : t("reader_title_original", docOriginalTitle);
  }
  titleDialog.showModal();
  titleField.select();
}

/** The dialog down without a word written - every way out but Save and Restore. */
function closeTitleDialog() {
  titleTarget = null;
  if (titleDialog !== null && titleDialog.open) titleDialog.close();
}

/**
 * Save pressed, Enter in the field, or Restore: the dialog down and the
 * title to the row. Restore is the empty title - `retitled`'s word for the
 * name the document came with.
 *
 * @param {string} text
 */
function onTitleSave(text) {
  const target = titleTarget;
  closeTitleDialog();
  if (target !== null) void applyTitle(target, text);
}

/**
 * The title landing on the document (D307): written first and shown after,
 * from the row as the write left it - the cleaned title, not the typed one,
 * and nothing changed where nothing changed. The notice when the write does
 * not land, as under a note.
 *
 * @param {NonNullable<typeof shown>} target
 * @param {string} text
 */
async function applyTitle(target, text) {
  /** @type {{ title: string } | null} */
  let row;
  try {
    const at = Date.now();
    row = target.origin === "book" ? await setBookTitle(target.url, text, at) : await setArticleTitle(target.url, text, at);
  } catch {
    showNotice(t("reader_list_write_failed"));
    return;
  }
  if (row === null || shown !== target) return;
  showTitle(row.title);
  await refreshActions();
}

/**
 * A new title over the document on screen, in the places its render put
 * the old one: the heading, the tab, and the name a stretch of a book past
 * its beginning is announced by.
 *
 * @param {string} title
 */
function showTitle(title) {
  if (titleElement !== null) titleElement.textContent = title;
  document.title = `${title} - re/read`;
  if (article !== null && article.hasAttribute("aria-label")) article.setAttribute("aria-label", title);
}

/**
 * The export rows of the menu (D229), over the document on screen: the
 * book file and the text page, each with its line - what the file is
 * before the press, what the last press came to after it (`exportNote`,
 * the pictures row's own pattern). Nothing over a page not yet saved: the
 * file is written from the stored copy, and there is none. Greyed while a
 * file is being written, so a second press does not start a second one.
 *
 * @param {NonNullable<typeof shown>} target
 * @param {SavedMeta | BookMeta | null} row
 */
function refreshExportRows(target, row) {
  if (navExportEpub !== null) {
    navExportEpub.hidden = row === null;
    navExportEpub.disabled = documentExport;
  }
  if (navExportMarkdown !== null) {
    navExportMarkdown.hidden = row === null;
    navExportMarkdown.disabled = documentExport;
  }
  const note = exportNote !== null && exportNote.url === target.url ? exportNote : null;
  if (navExportEpubHint !== null) {
    navExportEpubHint.textContent =
      note !== null && note.format === "epub" ? note.text : t("reader_export_epub_hint");
  }
  if (navExportMarkdownHint !== null) {
    navExportMarkdownHint.textContent =
      note !== null && note.format === "markdown" ? note.text : t("reader_export_markdown_hint");
  }
}

/**
 * An export row pressed (D229): the document on screen written as the
 * file the row names and handed to the browser as a download, the row's
 * line saying what was written - or that it could not be (a book whose
 * text the database no longer holds whole). The menu stays open, the
 * pictures row's manner: the line under the row is the report. The
 * document is the one the press was made on, whatever is on screen when
 * the file is done; the line is redrawn only if it still is.
 *
 * The press is answered in the row's own line before the document is read
 * (2026-11-15): it says the file is being written and how far it is, in
 * whole percent - a long book takes a while on a slow device, and the two
 * greyed rows alone were no answer. The line is kept where the report will
 * be (`exportNote`), so the menu closed and opened again shows it still.
 *
 * @param {import("./export-doc.js").ExportFormat} format
 */
async function onExportPress(format) {
  const target = shown;
  if (target === null || documentExport) return;
  documentExport = true;
  for (const button of [navExportEpub, navExportMarkdown]) if (button !== null) button.disabled = true;
  const line = format === "epub" ? navExportEpubHint : navExportMarkdownHint;
  /** @param {number} fraction */
  const say = (fraction) => {
    const percent = Math.round(fraction * 100).toLocaleString();
    exportNote = { url: target.url, format, text: t("reader_export_doc_progress", [percent]) };
    if (line !== null && shown?.url === target.url) line.textContent = exportNote.text;
  };
  say(0);
  /** @type {string} */
  let text;
  try {
    await nextPaint();
    const file = await exportDocument(target.origin === "book" ? "book" : "article", target.url, format, say);
    if (file === null) {
      text = t("reader_export_doc_failed");
    } else {
      const size = downloadFile(file.content, file.filename, file.type);
      text = t("reader_export_doc_done", [file.filename, fileSize(size)]);
    }
  } catch {
    text = t("reader_export_doc_failed");
  }
  documentExport = false;
  exportNote = { url: target.url, format, text };
  for (const button of [navExportEpub, navExportMarkdown]) if (button !== null) button.disabled = false;
  if (shown?.url !== target.url) return;
  if (line !== null) line.textContent = text;
}

/**
 * What the pictures row and the line under the header were last drawn from
 * (`refreshPicturesRow`): the document and its light row. Kept so that the
 * Pictures setting changing (D318) draws them again without asking the
 * database - what the document keeps has not moved, only how it stands.
 *
 * @type {{
 *   target: { origin: "live" | "saved", url: string }
 *     | { origin: "book", url: string, segmentIndex: number, segmentCount: number },
 *   row: SavedMeta | BookMeta | null,
 * } | null}
 */
let picturesRowOf = null;

/**
 * What the press on the line under the header does (D319): the look
 * through the document's pictures while the line counts the hidden ones,
 * the pictures row's own act - the offer, the stop - otherwise.
 */
let picturesLineLooks = false;

/**
 * The pictures row of the menu (D145), over the document on screen. Three
 * states, told apart by the database's light row and the save under way:
 * the offer, with how many pictures the text asks for; the save, with its
 * progress and the stop; the removal, with what the pictures take. Nothing
 * over a page not yet saved, or an article whose text asks for no picture -
 * the articles saved before pictures among them, since their text kept no
 * address to ask for. Over a book (D183) only the third state: its
 * pictures came with the file, and the file is not here to ask again.
 *
 * @param {NonNullable<typeof shown>} target
 * @param {SavedMeta | BookMeta | null} row
 */
function refreshPicturesRow(target, row) {
  picturesRowOf = { target, row };
  picturesLooked = 0;
  // How the pictures stand - "Large" while nobody has chosen (D321).
  const standing = effectivePictures(settings.reader);
  // The captions of hidden pictures carry the press that shows them
  // (`caption-acts.js`). Dressed here because the same facts say it, at
  // the same moments: a text rendered, its pictures downloaded or removed,
  // the Pictures setting changed.
  if (contentElement !== null) dressCaptions(contentElement, standing === "hidden");
  if (navPictures === null || navPicturesLabel === null || navPicturesHint === null) return;
  const book = target.origin === "book";
  const root = contentRoot();
  const task = picturesTask !== null && picturesTask.url === target.url ? picturesTask : null;
  const state = picturesState({
    saved: row !== null,
    book,
    asked: book || row === null || root === null ? 0 : pictureSources(root).length,
    kept: row?.pictures ?? null,
    saving: task !== null,
  });
  const note = picturesNote !== null && picturesNote.url === target.url ? picturesNote.text : null;

  // The hint of an article's pictures ends on what happens to them once
  // downloaded, and with pictures set to hidden (D318) that is not "shown
  // in the article" - under the offer or under the removal alike. A book's
  // hint says where its pictures came from and promises nothing about them.
  const downloadHint = standing === "hidden" ? t("reader_pictures_hint_hidden") : t("reader_pictures_hint");

  navPictures.hidden = state.kind === "hidden";
  navPicturesHint.hidden = state.kind === "hidden";

  // The look through the document's pictures (D319), over a document that
  // shows any of its own: a book by its row's count - the whole book's, not
  // the stretch's on screen - an article by the pictures standing in its
  // text, each counted once.
  const looked = book ? (row?.pictures?.count ?? 0) : row === null ? 0 : shownPictureElements().length;
  if (navGallery !== null) {
    navGallery.hidden = looked === 0;
    navGallery.textContent = t("reader_gallery", looked.toLocaleString());
    // The count the word about pictures names this row by (D321) - kept
    // only while the row is there to be named.
    picturesLooked = looked;
  }
  if (state.kind === "saving") {
    navPicturesLabel.textContent = task?.label ?? "";
    navPicturesHint.textContent = t("reader_pictures_stop");
  } else if (state.kind === "kept") {
    navPicturesLabel.textContent = t("reader_pictures_remove", megabytes(state.bytes));
    navPicturesHint.textContent = note ?? (book ? t("reader_pictures_book_hint") : downloadHint);
  } else if (state.kind === "offer") {
    navPicturesLabel.textContent = t("reader_pictures_save", state.count.toLocaleString());
    navPicturesHint.textContent = note ?? downloadHint;
  }

  // The line under the header (D231) carries the offer and the save:
  // downloaded pictures stand in the text and are their own announcement,
  // and the removal stays a menu act. What the last press came to - none
  // could be downloaded, pictures removed - takes the sentence's place,
  // with the press beside it to try again. Pictures set to hidden (D318)
  // announce nothing, so the line stays over the ones a document keeps and
  // says how many are not shown - with the press that shows them one at a
  // time (D319) - and the offer's press stops promising to show them
  // (`picturesLine`).
  if (picturesOffer === null || picturesOfferText === null || picturesOfferButton === null) return;
  const line = picturesLine(state, standing);
  if (line.kind === "saving") {
    picturesOfferText.textContent = task?.label ?? "";
    picturesOfferButton.textContent = t("reader_pictures_offer_stop");
  } else if (line.kind === "offer") {
    picturesOfferText.textContent = note ?? plural(line.count, "reader_pictures_offer");
    picturesOfferButton.textContent = line.shows
      ? t("reader_pictures_offer_button")
      : t("reader_pictures_offer_button_hidden");
  } else if (line.kind === "kept-hidden") {
    picturesOfferText.textContent = t("reader_pictures_hidden_count", line.count.toLocaleString());
    picturesOfferButton.textContent = t("reader_pictures_view");
  }
  picturesLineLooks = line.kind === "kept-hidden";
  picturesOffer.hidden = line.kind === "none";
}

/**
 * The pictures row pressed: the stop of a save under way, the removal of
 * pictures kept, or the save of the ones the text asks for - one press,
 * the same row, what it says decided by `refreshPicturesRow`. The document
 * is opened again from the database when the press has done its work, so
 * what is on screen is what is stored, pictures included or not; the
 * reading position rides through the reopening like through any other -
 * a book at the part that was on screen.
 */
async function onPicturesPress() {
  const target = shown;
  if (target === null) return;
  if (target.origin === "book") {
    const book = await getBook(target.url).catch(() => null);
    if (shown !== target || book === null || book.pictures === undefined) return;
    try {
      await deleteBookPictures(target.url);
      bookPicturePlaces = null;
      picturesNote = { url: target.url, text: t("reader_pictures_removed") };
    } catch {
      picturesNote = { url: target.url, text: t("reader_pictures_failed") };
    }
    if (shown === target) await openBook(target.url, target.segmentIndex);
    return;
  }
  if (picturesTask !== null) {
    if (picturesTask.url === target.url) picturesTask.controller.abort();
    return;
  }
  const meta = await getArticleMeta(target.url).catch(() => null);
  if (shown !== target || meta === null) return;

  if (meta.pictures !== undefined) {
    try {
      await deletePictures(target.url);
      picturesNote = { url: target.url, text: t("reader_pictures_removed") };
    } catch {
      picturesNote = { url: target.url, text: t("reader_pictures_failed") };
    }
    if (shown === target) await openSaved(target.url);
    return;
  }

  const root = contentRoot();
  const sources = root === null ? [] : pictureSources(root);
  if (sources.length === 0) return;
  const controller = new AbortController();
  /** @param {number} done @param {number} bytes */
  const progress = (done, bytes) =>
    t("reader_pictures_progress", [done.toLocaleString(), sources.length.toLocaleString(), megabytes(bytes)]);
  picturesTask = { url: target.url, controller, label: progress(0, 0) };
  refreshPicturesRow(target, meta);
  try {
    const result = await savePictures(target.url, sources, {
      signal: controller.signal,
      onProgress: ({ done, bytes }) => {
        if (picturesTask?.controller !== controller) return;
        picturesTask.label = progress(done, bytes);
        if (shown?.url === target.url) {
          if (navPicturesLabel !== null) navPicturesLabel.textContent = picturesTask.label;
          if (picturesOfferText !== null) picturesOfferText.textContent = picturesTask.label;
        }
      },
    });
    picturesNote = result.aborted
      ? null
      : {
          url: target.url,
          text:
            result.saved === 0
              ? t("reader_pictures_none")
              : plural(result.of, "reader_pictures_done", [
                  result.saved.toLocaleString(),
                  megabytes(result.bytes),
                ]),
        };
  } catch {
    picturesNote = { url: target.url, text: t("reader_pictures_failed") };
  } finally {
    if (picturesTask?.controller === controller) picturesTask = null;
  }
  if (shown === target) await openSaved(target.url);
}

/**
 * Save this live page - one press, no confirmation: a copy written is
 * nothing lost. Taking it out again is Delete's act, with its two presses,
 * the same over this page as over a copy opened from the list (D185): the
 * second press of the toggle that once stood here dropped the copy with its
 * highlights in one go, while the same copy asked "Sure?" from the list.
 * What gets written is the rebuilt tree exactly as it is on screen,
 * serialized by reading it back - nothing here ever assigns markup. The press
 * is a yes that outlives the row: the address comes off this tab's declined
 * list (D124).
 */
async function onKeepPress() {
  const target = shown;
  if (target === null || target.origin !== "live") return;

  try {
    // Never over an existing row: the copy carries highlights and the
    // reading position, and rewriting it would take them (D124). A row that
    // got here first only means the bar is behind - it catches up below.
    const existing = await getArticleMeta(target.url);
    if (shown !== target) return;
    if (existing === null) {
      if (!(await saveShownLive(target))) return;
      setKeepDeclined(target.url, false);
    }
  } catch {
    showNotice(t("reader_list_write_failed"));
    return;
  }
  if (shown === target) void refreshActions();
}

/**
 * The saving half of the toggle above, shared with the highlighter's first
 * mark on a live page (D106): one door into the database, whoever knocks.
 * False when there was nothing whole to save - the caller decides whether
 * that is a quiet end (the button) or a failure (a mark with no row).
 *
 * @param {NonNullable<typeof shown>} target
 * @returns {Promise<boolean>} whether the row is written
 */
async function saveShownLive(target) {
  if (article === null || contentElement === null || titleElement === null) return false;
  const root = contentElement.firstElementChild;
  const { byline, siteName } = ("credit" in target ? target.credit : undefined) ?? {};
  const record = savedArticle({
    url: target.url,
    title: titleElement.textContent ?? "",
    content: root === null ? "" : root.innerHTML,
    dir: article.getAttribute("dir"),
    lang: article.getAttribute("lang"),
    byline,
    siteName,
    savedAt: Date.now(),
  });
  if (record === null) return false;
  await putArticle(record);
  cloudCopy.sendByItself();
  return true;
}

/**
 * The clock of a saved page opened again from its site (D330, `openedAgain`):
 * the place it holds stays, the moment becomes now. Nothing for a page the
 * list does not hold - there is no row for a clock to stand under - and
 * quiet on every failure, like every write about a place.
 *
 * @param {NonNullable<typeof shown>} target
 */
async function windOpened(target) {
  try {
    if ((await getArticleMeta(target.url)) === null) return;
    const record = openedAgain(await getPosition(target.url), target.url, Date.now());
    if (record !== null) await putPosition(record);
  } catch {
    // A clock not wound costs a row its place in the list's order, no more.
  }
}

/**
 * A live article's action rows, drawn once the database has had its say about
 * this address (D124). With "Save in the offline reading list by default" on
 * - and it is on unless somebody turned it off - a page opened here is saved
 * as it opens, so the rows wait for that write: a bar offering Save for a
 * moment and then Delete and the read mark would be a flicker on e-ink and
 * wrong for as long as it lasted.
 *
 * The keep is only ever on the way in and only when the address is not in the
 * list yet (`keptRow`): a stored copy carries the highlights and the reading
 * position, and reopening a page must never be the thing that erases them.
 *
 * The setting is read fresh rather than taken from this page's copy: the
 * first render can outrun the settings load at the foot of this file, and a
 * default that saves would then save against a switch somebody turned off.
 *
 * @param {NonNullable<typeof shown>} target
 */
async function openLiveActions(target) {
  // A row saved before the names under the title were kept (D390) gets them
  // now, from the page that still says them; any other row is left alone.
  if ("credit" in target && target.credit !== undefined) void setCredit(target.url, target.credit).catch(() => undefined);
  // A page the list already holds, opened again from its site, is the
  // document opened last (D330): its row's clock is wound, so the list
  // stands it first. Asked before the keep below - a row that keep writes
  // is new, and stands first by the moment it was saved.
  void windOpened(target);
  try {
    const { keepArticles } = await readConfig();
    if (keepArticles && shown === target && !declinedKeeps().has(target.url)) await keptRow(target);
  } catch {
    // The same word the Save button uses for a write that did not land. The
    // rows drawn below will say Save, which is then the truth.
    showNotice(t("reader_list_write_failed"));
  }
  if (shown === target) await refreshActions();
}

/**
 * Delete the document on screen from its own view - two presses on the same
 * spot, because this copy is the only copy and offline there is no getting
 * it back. The question is asked by changing the text, not by a dialog or an
 * undo timer: both are flashes on e-ink, and neither is more honest. The same
 * armed state as the rows' Delete, so the same rules stand it down. Two
 * spots ask it - the bar and the row under the last line - and either leads
 * to the list: over a live page too, and from however deep this page's own
 * entries stand, the walk the menu's list row takes (Michał's calls,
 * 2026-09-05 - a plain step back from a document opened off its own
 * highlights page landed on the highlights of a document that was no longer
 * there). The press was about the copy, and once it is gone the list is
 * where the reader expects to stand. The tab's live page stays declined
 * (D124), so Back onto it does not keep it again.
 *
 * @param {HTMLElement | null} button the Delete that was pressed
 */
async function onRemovePress(button) {
  const target = shown;
  if (target === null) return;
  if (!(button instanceof HTMLButtonElement)) return;

  if (!button.hasAttribute("data-armed")) {
    // The question must not move the target out from under the finger. Which
    // of verb and question runs longer now differs by catalogue ("Usuń" asks
    // "Na pewno?", "Supprimer" asks "Sûr ?"), so the width is held as
    // min-width, anchored on the left edge the row aligns to: the button
    // never shrinks, and can only grow rightward. The menu's row (D272) is
    // as wide as the menu whatever it says, and holds nothing.
    if (button !== navDelete) button.style.minWidth = `${button.offsetWidth}px`;
    armDelete(button);
    return;
  }

  // The confirmed press from the menu leaves the document, and the menu
  // with it: the list must not open under a panel about a text that is gone.
  if (button === navDelete) closePanels();

  try {
    // The reader's own deletion, remembered with its moment (D359).
    if (target.origin === "book") await deleteBook(target.url, Date.now());
    else await deleteArticle(target.url, Date.now());
  } catch {
    showNotice(t("reader_list_write_failed"));
    return;
  }
  if (target.origin !== "book") setKeepDeclined(target.url, true);
  if (shown !== target) return;
  // The walk without the fresh start (D306): a document found by a search
  // and deleted lands on the results it was found in - the next one of a
  // kind is right there.
  walkToList();
}

/**
 * Which parts of the document on screen were already counted as finished
 * (D209): one document deep, forgotten when another opens.
 */
const readLedger = new ReadLedger();

/**
 * The part on screen counted as finished (D209): its underlined occurrences
 * go to the saved phrases they belong to, through the reading side's report.
 * Once per part per opening of the document, whichever gesture says so - the
 * Next under the text, or Mark as read - and never for the whole book: the
 * parts already left through Next are counted, and the mark over a book
 * counts only the part it was pressed on.
 */
function countFinished() {
  const target = shown;
  if (target === null) return;
  const part = target.origin === "book" ? target.segmentIndex : 0;
  if (!readLedger.claim(target.url, part)) return;
  reportRead();
}

/**
 * Mark the article read, or unread again - only ever by hand, from here:
 * opening an article is not reading it (D-g).
 */
async function onMarkReadPress() {
  const target = shown;
  if (target === null) return;

  try {
    // Marking counts the part on screen as finished (D209) - marking, never
    // unmarking, and over a book only this part: the parts before it were
    // counted as Next under their text left them, and the mark is the last
    // part's way of arriving. Before the write, while the page still shows
    // what is being marked.
    // The press's own moment goes with the mark both ways (D356): taking a
    // mark off leaves no moment in `readAt`, and another device has to tell
    // "marked unread again" from "never read".
    const now = Date.now();
    if (target.origin === "book") {
      const book = await getBook(target.url);
      if (shown !== target || book === null) return;
      if (book.readAt === null) countFinished();
      await setBookReadAt(target.url, book.readAt === null ? now : null, now);
    } else {
      const meta = await getArticleMeta(target.url);
      if (shown !== target || meta === null) return;
      if (meta.readAt === null) countFinished();
      await setReadAt(target.url, meta.readAt === null ? now : null, now);
    }
  } catch {
    showNotice(t("reader_list_write_failed"));
    return;
  }
  if (shown === target) void refreshActions();
}

/**
 * Puts the settings onto the document: two lengths as custom properties, the
 * theme and the typeface as attributes on the root. The stylesheet does the
 * rest. The shared part - paper, typeface, text size - goes through
 * `lib/appearance.js`, where the names live (D104: the phrases page wears the
 * same three); the column's measure and the links mode are this page's own.
 *
 * Setting properties through the CSSOM rather than writing a `<style>` element,
 * which the content security policy of an extension page does not allow - the
 * same reason the bubble builds its stylesheet the way it does.
 *
 * @param {import("../lib/config.js").ReaderConfig} reader
 */
function applyAppearance(reader) {
  const root = document.documentElement;
  applyReading(root, reader);
  root.dataset["readerLinks"] = reader.links;
  // The typography rows (D225), stamped the way the links mode is: each
  // a name with a rule in reader.css under it, and each default a name
  // no rule matches - the article as it has always been drawn.
  root.dataset["readerLineHeight"] = reader.lineHeight;
  root.dataset["readerAlign"] = reader.align;
  root.dataset["readerHyphens"] = reader.hyphens;
  root.dataset["readerParagraphs"] = reader.paragraphs;
  // How the pictures stand in the text (D318), a name with its rule too:
  // `large` matches none and is the picture as it has always been drawn.
  // The way in force, that is - large while nobody has chosen (D321).
  const pictures = effectivePictures(reader);
  root.dataset["readerPictures"] = pictures;
  // The layout (D233), stamped the same way: the stylesheet takes the
  // finger's scroll away under it, and the page table below answers to it.
  // The layout in force, that is - pages while nobody has chosen (D279).
  const layout = effectiveLayout(reader);
  root.dataset["readerLayout"] = layout;
  // Whether the page count stands at the foot (D238): the stylesheet gives
  // the foot its line under this, and the band ends above it either way.
  root.dataset["readerPageNumber"] = String(reader.pageNumber);
  root.style.setProperty("--reader-measure", `${reader.measure}ch`);
  // The measure again with the text size cancelled out of it: `ch` scales
  // with the font, which is right for the article's column (a measure counts
  // characters) and wrong for the list views, whose width is layout - the
  // whole page breathed when the size stepped (Michał's report). The same
  // count re-expressed against the default size stands still however the
  // text grows; reader.css caps the list and highlights views on this twin.
  const pinned = (reader.measure * DEFAULTS.reader.fontSize) / reader.fontSize;
  root.style.setProperty("--reader-measure-pinned", `${pinned.toFixed(2)}ch`);
  // The wet stroke's ink (D106): the pen's, until a handle drag borrows the
  // mark's own for its duration (D181).
  wearDraftInk(reader.markerColor);

  if (sizeValue !== null) sizeValue.textContent = String(reader.fontSize);
  if (measureValue !== null) measureValue.textContent = String(reader.measure);
  // The Custom choice stands only while the settings hold a name (D163) -
  // a choice of nothing would be a button that does nothing - and wears the
  // name itself as its title, so a hover says which font "Custom" means.
  if (fontOwn !== null) {
    fontOwn.hidden = reader.fontFamily.length === 0;
    fontOwn.title = reader.fontFamily;
  }
  // The bar folded or out (the bookmark tab's stored choice), stamped for
  // the stylesheet - which folds it only over an article, the same scope
  // the stuck bar lives by.
  root.dataset["readerChrome"] = reader.chromeHidden ? "hidden" : "shown";
  updateChromeTab();
  // The bar laid out again after a fold is the one room change the
  // full-screen tool cannot see for itself.
  refreshFullscreenTool();
  applyLinkStops(reader.links);
  // The pictures answer a press while they are shown (D318, D404). The
  // dialog a picture is shown in stays as it is: since D319 it is opened
  // from the menu as well, under any setting. The line under the header
  // and the menu's hint say how the pictures stand, so they are drawn
  // again from what they were last drawn from.
  applyPictureStops(pictures);
  if (picturesRowOf !== null && picturesRowOf.target === shown) refreshPicturesRow(picturesRowOf.target, picturesRowOf.row);

  // The rows of named choices, each button's attribute against the name
  // in force: one list for all of them, so a row is one line here.
  /** @type {[string, string][]} */
  const named = [
    ["data-theme", reader.theme],
    ["data-font", reader.font],
    ["data-line-height", reader.lineHeight],
    ["data-align", reader.align],
    ["data-hyphens", reader.hyphens],
    ["data-paragraphs", reader.paragraphs],
    ["data-pictures", pictures],
    ["data-layout", layout],
    ["data-links", reader.links],
    ["data-marker-color", reader.markerColor],
  ];
  for (const [attribute, current] of named) {
    for (const button of document.querySelectorAll(`[${attribute}]`)) {
      button.setAttribute("aria-pressed", String(button.getAttribute(attribute) === current));
    }
  }

  // The mark toolbar's swatches speak for the pen while no mark is active
  // (D107), so a new ink - picked in Aa, on the bar itself, or in another
  // tab - has to reach them through the same road every setting takes.
  refreshMarkBar();
  // The panel's own rows just changed height with the text size, and one of
  // them may have come or gone (D246): what stands below its fold changed
  // with them.
  dressPanelMore();
  // A size or measure change reflows the article under the note badges;
  // reading fresh boxes here sees the layout the new variables made.
  showNoteBadges();
  // The same reflow cuts the pages elsewhere (D233): the table is measured
  // again on the next ask - from the page being read, whose first line is
  // found again in the re-wrapped text (D238) - and the window squares
  // with that page. The layout just switched, there is no table to keep,
  // and the page is the one under the line at the top of the screen.
  pagesStale = true;
  settleLayout();
}

/**
 * The two ways an anchor stays a link even dressed as text (D95): the tab
 * order, where it would catch a focus ring on what reads as body text, and the
 * browser's link drag, which would eat the word-selection gesture right where
 * it is most wanted. Both taken away in plain mode, both given back in active.
 * The stylesheet handles the look and `onArticleLink` the press; this walk
 * runs again for every article rendered, because the anchors are new each time.
 *
 * @param {import("../lib/config.js").ReaderConfig["links"]} links
 */
function applyLinkStops(links) {
  if (contentElement === null) return;
  for (const anchor of contentElement.querySelectorAll("a[href]")) {
    if (links === "plain") {
      anchor.setAttribute("tabindex", "-1");
      anchor.setAttribute("draggable", "false");
    } else {
      anchor.removeAttribute("tabindex");
      anchor.removeAttribute("draggable");
    }
  }
}

/**
 * The pictures of the text on screen, dressed for how they stand (D318) -
 * the links' walk above, for pictures, and run at the same two moments: a
 * text standing up, and the setting moving under it.
 *
 * Each shown picture is told its own proportions (`--picture-ratio`, from
 * the size the database gave it), which is what lets the stylesheet end a
 * small picture's box where the picture ends. And each picture shown, small
 * or large (D404), is a press: a stop in the tab order, a button to whoever
 * hears the page rather than sees it, with a title that says what the press
 * does. All of it taken back while pictures are hidden: nothing is there to
 * press or to stop at.
 *
 * Only pictures with an address of this page's making: a picture nobody
 * downloaded takes no room and answers nothing - and a live page, the one
 * text whose markup is ever read back to be stored, has no other kind.
 *
 * @param {"large" | "small" | "hidden"} pictures the way in force
 *   (`effectivePictures`)
 */
function applyPictureStops(pictures) {
  if (contentElement === null) return;
  for (const picture of contentElement.querySelectorAll("img[src]")) {
    if (!(picture instanceof HTMLImageElement)) continue;
    const ratio = pictureRatio(picture.getAttribute("width"), picture.getAttribute("height"));
    if (ratio !== null) picture.style.setProperty("--picture-ratio", ratio);
    if (pictures !== "hidden") {
      picture.setAttribute("tabindex", "0");
      picture.setAttribute("role", "button");
      picture.title = t("reader_picture_open");
    } else {
      picture.removeAttribute("tabindex");
      picture.removeAttribute("role");
      picture.removeAttribute("title");
    }
  }
}

/**
 * Whether the next step back through the history is the shown picture's own
 * (D318) - the entry its opening wrote, stepped off after a close by hand -
 * and so shows nothing: the view under the picture never left.
 */
let pictureStep = false;

/**
 * The pictures the text on screen shows, each address once, in the text's
 * order (D319): an article's pictures whole, or the ones of the stretch of
 * a book on screen. A picture nobody downloaded has no address of this
 * page's making and is not among them; one hidden by the Pictures row
 * (D318) is - hidden is how it stands in the text, not whether it is kept.
 *
 * @returns {HTMLImageElement[]}
 */
function shownPictureElements() {
  if (contentElement === null) return [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {HTMLImageElement[]} */
  const found = [];
  for (const picture of contentElement.querySelectorAll("img[src]")) {
    if (!(picture instanceof HTMLImageElement)) continue;
    const address = picture.getAttribute("src") ?? "";
    if (address.length === 0 || seen.has(address)) continue;
    seen.add(address);
    found.push(picture);
  }
  return found;
}

/**
 * The top-level block of the text an element stands in, by its index - the
 * numbering the reading position and the highlights count in - or null for
 * an element that is not in the text.
 *
 * @param {Element} element
 * @returns {number | null}
 */
function blockIndexOf(element) {
  const root = contentRoot();
  if (root === null) return null;
  for (let node = /** @type {Element | null} */ (element); node !== null && node !== root; node = node.parentElement) {
    if (node.parentElement === root) return Array.prototype.indexOf.call(root.children, node);
  }
  return null;
}

/**
 * The box a picture of the text on screen stands in, window coordinates:
 * its own, or - for a picture the Pictures row hides (D318), which has
 * none - the box of what stands where it would: its figure with the
 * caption still in it, the block around it, or the next block of the text
 * when the picture was a block by itself. Null when nothing around it has a
 * box either.
 *
 * @param {Element} picture
 * @returns {DOMRect | null}
 */
function pictureBox(picture) {
  const root = contentRoot();
  for (let node = /** @type {Element | null} */ (picture); node !== null && node !== root; node = node.parentElement) {
    if (node.getClientRects().length > 0) return node.getBoundingClientRect();
    if (node.parentElement !== root) continue;
    for (let next = node.nextElementSibling; next !== null; next = next.nextElementSibling) {
      if (next.getClientRects().length > 0) return next.getBoundingClientRect();
    }
    for (let earlier = node.previousElementSibling; earlier !== null; earlier = earlier.previousElementSibling) {
      if (earlier.getClientRects().length > 0) return earlier.getBoundingClientRect();
    }
  }
  return null;
}

/**
 * The band of the window the text is read in right now: the page's band
 * read by pages, the strip under the stuck chrome scrolled.
 *
 * @returns {{ top: number, bottom: number }}
 */
function readingBand() {
  return paged() ? pageBand() : readableBand();
}

/**
 * Where a picture of the text on screen stands as seen from the reading
 * (`boxSide`). One with no box anywhere near it is put after everything.
 *
 * @param {Element} picture
 * @returns {import("../lib/reader/gallery.js").PictureSide}
 */
function sideOf(picture) {
  const box = pictureBox(picture);
  return box === null ? "after" : boxSide(box, readingBand());
}

/**
 * A picture of the text on screen as the dialog shows it (D318, D319): the
 * one already standing in the text, behind the same address - nothing is
 * read or decoded twice. The way into the text is offered only for a
 * picture that is not on the page under the dialog already.
 *
 * @param {HTMLImageElement} picture
 * @param {number} segmentIndex the stretch on screen - an article's is zero
 * @param {string | null} chapter the chapter's title, for a book that has one there
 * @returns {import("./picture-gallery.js").PictureView}
 */
function shownPictureView(picture, segmentIndex, chapter) {
  const block = blockIndexOf(picture);
  return {
    address: picture.getAttribute("src") ?? "",
    alt: picture.alt,
    caption: captionOf(picture),
    chapter,
    place:
      block === null || sideOf(picture) === "here"
        ? null
        : { segmentIndex, block, src: picture.getAttribute(SOURCE_ATTRIBUTE) ?? "" },
    owned: false,
  };
}

/**
 * What the reader page knows about a document's pictures on top of what
 * the dialog asks for (`PictureSource`): where each stands as seen from
 * the reading, and which of them a picture pressed in the text is.
 *
 * @typedef {import("./picture-gallery.js").PictureSource & {
 *   sides: () => Promise<import("../lib/reader/gallery.js").PictureSide[]>,
 *   find: (picture: HTMLImageElement) => number | null,
 * }} DocPictures
 */

/**
 * The pictures of the article on screen (D319): the ones standing in its
 * text. The whole article is rendered, so nothing is read from anywhere.
 *
 * @returns {DocPictures}
 */
function articlePictures() {
  const pictures = shownPictureElements();
  return {
    count: pictures.length,
    view: async (at) => {
      const picture = pictures[at];
      return picture === undefined || !picture.isConnected ? null : shownPictureView(picture, 0, null);
    },
    sides: async () => pictures.map(sideOf),
    find: (pressed) => {
      const at = pictures.findIndex((picture) => picture.getAttribute("src") === pressed.getAttribute("src"));
      return at === -1 ? null : at;
    },
  };
}

/**
 * One picture pressed in the text, by itself: what a press on a small
 * picture shows (D318) wherever the document's pictures could not be read
 * as a whole. The press must never come to nothing.
 *
 * @param {HTMLImageElement} picture
 * @returns {DocPictures}
 */
function lonePicture(picture) {
  return {
    count: 1,
    view: async () => ({ ...shownPictureView(picture, 0, null), place: null }),
    sides: async () => ["here"],
    find: () => 0,
  };
}

/**
 * The pictures of the book on screen (D319): its rows in the pictures
 * store, counted by their keys and read one at a time - a book of three
 * hundred plates never has two of them in memory for this. A picture of
 * the stretch on screen is taken from the text, where it already stands.
 * For any other, its row is read, and the stretch it is first shown in for
 * its place, its caption and its chapter - which stretch that is, is read
 * once for the book, on demand (`bookPictureSegments`): nothing about it
 * is stored, so every book has it, the ones from before this among them.
 *
 * Null for a book that is gone, or keeps no pictures.
 *
 * @param {Extract<NonNullable<typeof shown>, { origin: "book" }>} target
 * @returns {Promise<DocPictures | null>}
 */
async function bookPictures(target) {
  const book = await getBook(target.url);
  if (book === null) return null;
  const indexes = await bookPictureIndexes(book);
  if (indexes.length === 0) return null;
  // Chapters only (D271): a place is a stretch named by its first words.
  const toc = (book.toc ?? []).filter((entry) => !isPlace(entry));
  /** @param {number} segmentIndex @param {number} block */
  const chapter = (segmentIndex, block) => chapterOf(toc, segmentIndex, block)?.title ?? null;

  /** The rows the stretch on screen shows, each to its element in the text. */
  const onScreen = () => {
    /** @type {Map<number, HTMLImageElement>} */
    const found = new Map();
    if (shown !== target) return found;
    for (const picture of shownPictureElements()) {
      const index = shownBookRows.get(picture.getAttribute(SOURCE_ATTRIBUTE) ?? "");
      if (index !== undefined && !found.has(index)) found.set(index, picture);
    }
    return found;
  };

  const places = async () => {
    if (bookPicturePlaces === null || bookPicturePlaces.url !== book.id) {
      bookPicturePlaces = { url: book.id, segments: firstSegments(await bookPictureSegments(book)) };
    }
    return bookPicturePlaces.segments;
  };

  return {
    count: indexes.length,
    view: async (at) => {
      const index = indexes[at];
      if (index === undefined) return null;
      const here = onScreen().get(index);
      if (here !== undefined) {
        const block = blockIndexOf(here);
        return shownPictureView(here, target.segmentIndex, block === null ? null : chapter(target.segmentIndex, block));
      }
      try {
        const segmentIndex = (await places()).get(index);
        const [row, segment] = await Promise.all([
          getBookPicture(book.id, index),
          segmentIndex === undefined ? null : getBookSegment(book.id, segmentIndex),
        ]);
        if (row === null) return null;
        const found =
          segment === null || segmentIndex === undefined ? null : storedPicturePlace(segment.blocks, row.src);
        return {
          address: URL.createObjectURL(new Blob([row.data], { type: row.mime })),
          alt: found?.alt ?? "",
          caption: found?.caption ?? null,
          chapter: found === null || segmentIndex === undefined ? null : chapter(segmentIndex, found.block),
          place:
            found === null || segmentIndex === undefined ? null : { segmentIndex, block: found.block, src: row.src },
          owned: true,
        };
      } catch {
        // A database that will not answer: the picture is not there to show.
        return null;
      }
    },
    sides: async () => {
      const local = onScreen();
      const elsewhere = await places().catch(() => /** @type {Map<number, number>} */ (new Map()));
      return indexes.map((index) => {
        const here = local.get(index);
        return here === undefined ? segmentSide(elsewhere.get(index), target.segmentIndex) : sideOf(here);
      });
    },
    find: (pressed) => {
      const index = shownBookRows.get(pressed.getAttribute(SOURCE_ATTRIBUTE) ?? "");
      const at = index === undefined ? -1 : indexes.indexOf(index);
      return at === -1 ? null : at;
    },
  };
}

/**
 * Where the reading stands, in the words the look through the pictures
 * remembers it by (`rememberedPicture`).
 *
 * @returns {import("../lib/reader/gallery.js").ReadingPlace | null}
 */
function placeNow() {
  const position = positionNow();
  return position === null
    ? null
    : { segmentIndex: position.segmentIndex, block: position.blockIndex, offset: position.offset ?? null };
}

/**
 * The first picture that reads, looking from one onward and then back from
 * it: a row that will not read must not keep the whole look shut.
 *
 * @param {DocPictures} source
 * @param {number} from
 * @returns {Promise<{ at: number, view: import("./picture-gallery.js").PictureView } | null>}
 */
async function firstReadable(source, from) {
  for (let at = from; at < source.count; at += 1) {
    const view = await source.view(at);
    if (view !== null) return { at, view };
  }
  for (let at = from - 1; at >= 0; at -= 1) {
    const view = await source.view(at);
    if (view !== null) return { at, view };
  }
  return null;
}

/**
 * Opens the look through the pictures of the document on screen (D319) -
 * the dialog a pressed picture is shown in (D318), on the page's own paper,
 * with an entry in the history so that the step back every platform offers
 * closes it instead of leaving the document under it.
 *
 * From a picture pressed in the text, on that picture. From the menu's row
 * and the line under the title, on the picture the last look was closed on
 * while the text has not moved since (`rememberedPicture`), and otherwise
 * on the one nearest the reading (`openingPicture`): on the page being
 * read, else the last one passed, else the first.
 *
 * Whatever else stood open is put away first - a panel, the pen, a bubble:
 * the dialog covers them, and a bubble left under it would wait for a
 * press that cannot reach it. The entry is written and the dialog shown
 * only once the first picture has been read and decoded, so the dialog
 * opens whole, in one repaint.
 *
 * @param {HTMLImageElement} [pressed] the picture pressed in the text
 */
async function openGallery(pressed) {
  const target = shown;
  if (target === null || galleryOpening || galleryOpen()) return;
  galleryOpening = true;
  try {
    closePanels();
    dismiss();
    /** @type {DocPictures | null} */
    let source = null;
    try {
      source = target.origin === "book" ? await bookPictures(target) : articlePictures();
    } catch {
      // A book whose rows cannot be read: a pressed picture is still shown.
    }
    if (shown !== target) return;
    let from = source === null || pressed === undefined ? null : source.find(pressed);
    if (pressed !== undefined && from === null) {
      source = lonePicture(pressed);
      from = 0;
    }
    if (source === null || source.count === 0) return;
    from ??=
      rememberedPicture(lastPicture, target.url, placeNow(), source.count) ?? openingPicture(await source.sides());
    if (from === null || shown !== target) return;
    const first = await firstReadable(source, from);
    if (first === null) return;
    await pictureReady(first.view.address);
    if (shown !== target || galleryOpen()) {
      if (first.view.owned) URL.revokeObjectURL(first.view.address);
      return;
    }
    history.pushState(pictureState(history.state), "");
    showGallery(source, first.at, first.view);
  } finally {
    galleryOpening = false;
  }
}

/** Puts the shown picture away, wherever the closing came from - a press,
 *  the cross, Esc, a step back, or the text changing under it. */
function closePicture() {
  closeGallery();
}

/**
 * Lands the text on a picture's place (D319): on the picture's own box
 * where the text on screen shows it - or, hidden (D318), on what stands
 * where it would - and on its block otherwise.
 *
 * @param {import("./picture-gallery.js").PicturePlace} place
 * @returns {boolean} whether there was a spot to land on
 */
function landOnPicture(place) {
  for (const picture of contentElement?.querySelectorAll("img") ?? []) {
    if (picture.getAttribute(SOURCE_ATTRIBUTE) !== place.src) continue;
    const box = pictureBox(picture);
    if (box !== null) return scrollToRect(box);
    break;
  }
  return scrollToBlock(place.block);
}

/**
 * The foot's "Show in the text" (D319): the dialog closes and the text
 * stands at the picture's place - in the stretch on screen by a landing
 * alone, in another stretch of a book through `openBook`, the road a row
 * of the contents takes. Where the reading stood is kept, and offered back
 * in the notice (`offerReading`): the picture was looked up, and the
 * reading goes on where it was. The notice stands first and the landing
 * after it, because the notice is part of the chrome the landing measures.
 *
 * @param {import("./picture-gallery.js").PicturePlace} place
 */
async function showPictureInText(place) {
  const target = shown;
  if (target === null) return;
  const before = positionNow();
  const scrolled = window.scrollY;
  closePicture();
  if (target.origin === "book" && place.segmentIndex !== target.segmentIndex) {
    await openBook(target.url, place.segmentIndex, place);
  }
  // Whatever stands here now must be the text the place is in: an opening
  // that was overtaken leaves another one on screen.
  const standing = shown;
  if (standing === null || standing.url !== target.url) return;
  if (standing.origin === "book" && standing.segmentIndex !== place.segmentIndex) return;
  if (before !== null) offerReading({ url: target.url, position: before, view: target, scrolled });
  if (landOnPicture(place)) savePositionNow();
}

/**
 * The notice over a text that was moved to a picture's place (D319): the
 * press that takes the reading back to where it was, and nothing else. No
 * sentence over it - the picture asked for stands on the screen, and the
 * press's own words say what it does; with one, the notice was two rows
 * tall, and read by pages its height is taken from the text (the stylesheet
 * lays a notice without a sentence out as one line). It leaves with the
 * first text that replaces this one, with its own cross, and with the press.
 *
 * @param {NonNullable<typeof readingBefore>} before
 */
function offerReading(before) {
  if (notice === null || noticeText === null || noticeAct === null) return;
  noticeText.textContent = "";
  offerMarkRemoval(null);
  noticeOffer = "place";
  readingBefore = before;
  const label = t("reader_picture_return");
  noticeAct.removeAttribute("data-label");
  noticeAct.removeAttribute("data-title");
  noticeAct.style.removeProperty("min-width");
  noticeAct.textContent = label;
  noticeAct.setAttribute("aria-label", label);
  noticeAct.hidden = false;
  notice.hidden = false;
}

/**
 * The notice's press after a look at a picture's place (D319): the text
 * back where the reading stood. Scrolled, over the render the place was
 * measured in, the window goes back to the very line it stood at. Read by
 * pages - where the notice standing and leaving cuts the pages again - the
 * place is restored as an opening restores it, by its line (D303). In
 * another stretch of the book the row is written first, and the book
 * opened at it: the opening restores from the row.
 */
async function returnToReading() {
  const before = readingBefore;
  const target = shown;
  // The notice first: it is part of the chrome the restore measures.
  hideNotice();
  if (before === null || target === null || target.url !== before.url) return;
  const { position } = before;
  if (target.origin === "book" && position.segmentIndex !== target.segmentIndex) {
    const now = Date.now();
    await putPosition({ ...position, updatedAt: now, movedAt: now }).catch(() => undefined);
    if (shown === target) await openBook(target.url, position.segmentIndex);
    return;
  }
  if (!paged() && before.view === target) scrollTo(0, before.scrolled);
  else restorePosition(position, target.origin === "book" ? target.segmentIndex : 0);
  readerMoved = true;
  savePositionNow();
}

/**
 * A press on the text that may be a press on a picture (D318; a large one
 * too since D404): a click, or Enter or Space with the focus on one. Nothing
 * where the same press has just turned the page (`turnsOverPicture`), and
 * nothing with the pen in the hand: every press on the text is the marker's
 * then, and one on a picture puts the pen down as one on bare text does -
 * the next press opens it.
 *
 * A picture is often a link as well, to its own file or to another page,
 * and where links are live the plain press is still the picture's: one rule
 * for every picture, and the link keeps the presses a browser gives it
 * besides (the middle button, Ctrl or Cmd, the menu).
 *
 * The focus a pointer leaves on the picture is taken off it. It would come
 * back when the view closes, and the Space that turns pages would open the
 * picture again instead.
 *
 * The pen is asked about as it was when the press began (`pressWithPen`):
 * by the time a click arrives the same press has put the pen away, and on
 * a mouse the picture opened on the press that was the marker's (found in
 * Chrome before the first review; a finger never got that far - the marker
 * claims its tap, and a claimed tap leaves no click). A click with no
 * pointer behind it - a key on a button, a screen reader - says so itself
 * (`detail` of zero) and is asked about the pen as it stands.
 *
 * @param {Event} event
 */
function onPicturePress(event) {
  const picture = event.target;
  if (!(picture instanceof HTMLImageElement) || !picture.hasAttribute("src")) return;
  if (event instanceof KeyboardEvent) {
    if (markerOn || (event.key !== "Enter" && event.key !== " ")) return;
    // Space would scroll the page, or turn it, under the picture just opened.
    event.preventDefault();
    event.stopPropagation();
  } else if (event instanceof MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (event.detail === 0 ? markerOn : pressWithPen) return;
    if (picture.closest("a[href]") !== null) event.preventDefault();
    if (event.detail !== 0 && turnsOverPicture()) return;
    if (event.detail !== 0) picture.blur();
  }
  void openGallery(picture);
}

/**
 * A press on the act a caption carries while its picture is hidden
 * (`caption-acts.js`): the picture over the whole window, in the look
 * through the document's pictures - which opens on it, and steps on from
 * it. A click is all there is to hear: the act is a button, and a key on
 * it clicks. With the pen in the hand the press is the marker's, on a
 * picture's own terms (`onPicturePress`).
 *
 * @param {Event} event
 */
function onCaptionPress(event) {
  if (!(event instanceof MouseEvent) || event.button !== 0) return;
  const picture = captionActPicture(event.target);
  if (picture === null) return;
  if (event.detail === 0 ? markerOn : pressWithPen) return;
  void openGallery(picture);
}

/**
 * The language the article is written in, which is what a voice has to be told
 * (D87): a page that declares one knows better than the language pair does,
 * and a page that declares none is being read for the pair's sake, so the
 * source language is the honest guess. The full tag rides through - `en-GB`
 * picks a British voice where the device has one - while the *choice* of voice
 * is stored under the primary subtag, so one pick serves every variant and
 * agrees with the settings page, which only ever knows the pair.
 *
 * With no pair chosen and no declaration the answer is `""` - a language
 * nobody has named. Every caller already has a manner for it: an utterance
 * with an empty `lang` speaks in the engine's default, and the quiet
 * lookup's own guard skips a dictionary it cannot name a language for.
 *
 * @returns {string}
 */
function speechLang() {
  const declared = article?.getAttribute("lang") ?? "";
  return primaryLanguage(declared).length > 0 ? declared : (settings.sourceLang ?? "");
}

/**
 * @returns {import("./read-aloud.js").ReadingVoice}
 */
function speechVoice() {
  const lang = speechLang();
  return {
    lang,
    voiceURI: settings.ttsVoices[primaryLanguage(lang)],
    // The engine's factor, out of the percent the config stores.
    rate: settings.ttsRate / 100,
  };
}

/**
 * The voice select in the panel: this device's voices able to read the article
 * on screen, behind a first line that means "let the browser pick". Redrawn
 * whenever the language or the settings may have moved, and when the engine's
 * list arrives - `getVoices` answers nothing until the browser has loaded the
 * voices, and `voiceschanged` is the only appointment it keeps.
 */
function renderVoiceChoice() {
  if (voiceChoice === null) return;
  const lang = speechLang();
  const stored = settings.ttsVoices[primaryLanguage(lang)];
  const voices = canSpeak() ? voicesFor(speechSynthesis.getVoices(), lang) : [];

  const fallback = document.createElement("option");
  fallback.value = "";
  fallback.textContent = t("options_tts_default");
  fallback.selected = stored === undefined;

  voiceChoice.replaceChildren(
    fallback,
    ...voices.map((voice) => {
      const option = document.createElement("option");
      option.value = voice.voiceURI;
      // The voice's own name plus its tag: two voices called "English" differ
      // only by where they are from, and the name alone would be a coin toss.
      option.textContent = `${voice.name} (${voice.lang})`;
      option.selected = voice.voiceURI === stored;
      return option;
    }),
  );
}

/**
 * What the settings say about the voice, put where it is read from: the two
 * controls in the panel, and the reading itself - which starts the current
 * sentence again when one of them really moved, so a speed changed mid-article
 * is heard now rather than after the paragraph (`readingVoice`).
 */
function applySpeech() {
  // The two rows stand only where a voice can be had - not on an engine
  // without the API, and not with reading aloud switched off (D148): an
  // empty voice select would be a promise nothing keeps.
  if (voiceSetting !== null) voiceSetting.hidden = !canSpeak();
  if (rateSetting !== null) rateSetting.hidden = !canSpeak();
  if (rateValue !== null) rateValue.textContent = speedFactor(settings.ttsRate);
  renderVoiceChoice();
  readingVoice(speechVoice());
}

/**
 * The reader's own rules (D176) on this page - the whole page, bar and lists
 * included, since the product owner's call of 2026-09-04: somebody who wants
 * another bar should be able to have it, and a wrong rule is undone on the
 * settings page, which the rules never reach. `dresser` keeps the adopted
 * sheet and swaps it as the text changes.
 */
const dressPage = dresser(document);

/**
 * One road for everything the settings decide on this page - how it looks and
 * what the voice does. Fed with what was actually stored rather than with what
 * was asked for: at either end of a scale the honest answer is "it did not
 * move", and the controls should show that instead of pretending.
 *
 * @param {import("../lib/config.js").Config} config
 */
function adoptConfig(config) {
  const spoke = canSpeak();
  const paceMoved = settings.readingPace !== config.readingPace;
  // The list's order (D330) chosen here, or in another tab: the list on
  // screen is drawn again in it, below, once the settings are in place.
  const sortMoved = settingsAdopted && settings.librarySort !== config.librarySort;
  // The word about ordinary pages (D329) is owed by a change: a pair where
  // the settings this page held had none. Before the stored settings are in
  // there is nothing to compare with - the defaults have no pair either.
  if (settingsAdopted && pagesChanged(settings, config, platform)) pagesOwed = true;
  settings = config;
  // The reading-aloud switch (D148) lands before anything below asks
  // `canSpeak`: the panel's rows, the bar's button and the quotes' speakers
  // all read their answer from it. Off takes the article's voice and a
  // quote's with it - a voice mid-sentence when the switch lands is a voice
  // that was just asked to be quiet.
  // The gesture is resolved again after a setting lands (D250): a choice
  // written here answers at once, and a choice cleared hands the question
  // back to the window's width.
  gestureNow = null;
  setSpeechOff(config.ttsOff);
  if (config.ttsOff) {
    stopReading();
    stopMarkSpeech();
  }
  applyAppearance(config.reader);
  // The word about pages (D279) leaves the moment a layout is chosen - by
  // its own button, in the Aa panel, in another tab - and is said now if the
  // text stood up before the stored settings arrived.
  settingsAdopted = true;
  if (noticeOffer === "layout" && config.reader.layout !== null) hideNotice();
  else offerScrollLayout();
  // The word about pictures (D321) on the same terms: gone the moment a
  // choice stands in the Pictures row, wherever it was made, and said now
  // if the document's rows were drawn before the stored settings arrived.
  if (noticeOffer === "pictures" && config.reader.pictures !== null) hideNotice();
  else offerPicturesWord();
  // The word about the list (D335) on the same terms: gone once it was
  // closed, in this tab or another, and said now if the list was drawn
  // before the stored settings arrived.
  if (noticeOffer === "list" && config.libraryWordSaid) hideNotice();
  else offerListWord();
  // The word about syncing (D381) on the same terms.
  if (noticeOffer === "cloud" && config.cloudWordSaid) hideNotice();
  else offerCloudWord();
  dressPage(config.customCss);
  applyUnderline(config);
  applySpeech();
  updateListen();
  // The highlights page draws its speakers row by row: a flip while it is on
  // screen redraws it, so no row keeps a button that would do nothing.
  if (spoke !== canSpeak() && marksShown !== null) void refreshMarks();
  // With translation off (D120) the saved phrases page loses its door here,
  // the way it does in the popup and the settings menu - the page itself
  // stays untouched, and unlocks with the switch. Unless a pair is chosen:
  // then the quiet vocabulary lives on this very page (D158), and a
  // vocabulary being written needs its door.
  if (navVocabulary !== null) {
    navVocabulary.hidden = config.translationOff && chosenPair(config) === null;
  }
  // The pair's row, the word about the pair and the book's line (D324)
  // follow the pair wherever it was chosen - here, in the popup, on the
  // settings page - and the switch that brings the dictionaries' pairs into
  // the list. Word and line are said again at once, from the pairs already
  // known, so that neither stands untrue while the stores are read.
  offerPairWord();
  showBookNote(notedBook);
  void renderPairChoice();
  // The word about ordinary pages (D329) leaves with the state it is about:
  // the switch set anywhere is the answer. Asked after the word about the
  // pair, which is about the text on screen and goes first.
  if (pagesOwed && !pagesWordStands(config, platform)) {
    pagesOwed = false;
    if (noticeOffer === "pages") hideNotice();
  }
  offerPagesWord();
  // The reading times are made at the reader's own pace (D228), and a pace
  // changed on the settings page reaches this tab the way every setting
  // does: the line under the title is redrawn from the count it holds, and
  // the list, when it is the room on screen, is read again - its rows carry
  // the minutes in their text. On the first adoption the stored pace
  // replaces the default's, and whatever is already drawn is redrawn with it.
  if (paceMoved) {
    renderFacts();
    if (document.body.dataset["view"] === "list") void refreshLibrary();
  }
  // The list's order (D330) on the same terms: the select says the order
  // the settings hold, and a list on screen is drawn again in an order
  // chosen here or in another tab - unless the pace has just redrawn it.
  if (librarySort !== null) librarySort.value = config.librarySort;
  if (sortMoved && !paceMoved && document.body.dataset["view"] === "list") void refreshLibrary();
}

/**
 * The underline row (D130): which weight is pressed, and whether the row is
 * on the panel at all. Outside `applyAppearance`, which dresses this page
 * from `config.reader` - the underline is worn by every page being read, so
 * it lives a level up in the settings, and the pages wearing it repaint
 * themselves off the same storage change this handler answers.
 *
 * Gone with translation switched off (D120), where nothing is underlined: a
 * dial over an invisible line is a promise the panel cannot keep.
 *
 * @param {import("../lib/config.js").Config} config
 */
function applyUnderline(config) {
  if (underlineSetting !== null) underlineSetting.hidden = config.translationOff;
  for (const button of document.querySelectorAll("[data-underline]")) {
    const wanted = button.getAttribute("data-underline");
    button.setAttribute("aria-pressed", String(wanted === config.underline));
  }
}

/**
 * Whether reading aloud is on offer, and whether it is happening. The button
 * is there for an article and only for an article: the reading list has no
 * text to read, and a device whose browser cannot speak never sees it at all.
 */
function updateListen() {
  if (listenButton === null) return;
  listenButton.hidden = shown === null || !canSpeak();
  listenButton.setAttribute("aria-pressed", String(readingState() !== "off"));
}

/**
 * The bar is the whole of what the reader sees about the state of the voice:
 * there while it reads or waits, gone the moment it is neither. Which is also
 * why nothing else has to be told when the article ends - the end of the
 * article is `off`, and `off` takes the bar with it.
 *
 * @param {import("./read-aloud.js").ReadingState} state
 */
function showSpeechBar(state) {
  // One tool in the hand at a time (Michał's word, 2026-08-17, repealing
  // D107's stacked pair): the voice starting puts the pen away, and the pen
  // picked up stops the voice (`setMarker`) - on a phone two strips stacked
  // over the window's foot cost more article than either tool was worth.
  if (state !== "off") setMarker(false);
  if (speechBar !== null) {
    // A keyboard's focus can be standing on the transport when the bar goes
    // (a keyboard start parks it there, `onListenPress`; a pointer's press
    // leaves none behind). It goes back to the switch that opened the bar,
    // the way the panels hand theirs back on Escape, rather than dropping
    // on the body for a keyboard to hunt from the top.
    if (state === "off" && speechBar.contains(document.activeElement)) listenButton?.focus();
    speechBar.hidden = state === "off";
    speechBar.dataset["state"] = state;
  }
  if (speechPlayLabel !== null) {
    speechPlayLabel.textContent =
      state === "paused" ? t("reader_speech_play") : t("reader_speech_pause");
  }
  updateListen();
}

/**
 * One step of the reading speed, from wherever the setting is now - read fresh,
 * because another tab may have moved it since this one drew itself, and applied
 * from what was actually stored, because at either end of the scale the honest
 * answer is "it did not move".
 *
 * The speed is not part of `reader`: it is one setting for both places a voice
 * speaks (the bubble's phrase and this article), so it lives beside them in the
 * config rather than inside the reader's appearance.
 *
 * @param {number} by
 */
async function stepRate(by) {
  const current = (await readConfig()).ttsRate;
  adoptConfig(await writeConfig({ ttsRate: clamp(current + by, TTS_RATE) }));
}

/**
 * A press in the panel belongs to the button it landed in, not to the element
 * that caught it (D132). Two of these rows draw the thing they are about
 * *inside* their buttons - the highlighter's ink, the underline's own line -
 * and aiming at that thing, which is the whole reason it is drawn, used to
 * land on it and be dropped (Michał's report, 2026-08-22: the first press on
 * an underline swatch did nothing, and only a second one, landing a pixel
 * off the line, took). The mark bar's inks have always been read this way.
 *
 * @param {Event} event
 */
async function onDisplayPress(event) {
  const target = event.target;
  const button = target instanceof Element ? target.closest("button") : null;
  if (!(button instanceof HTMLButtonElement)) return;

  const rate = button.getAttribute("data-rate");
  if (rate !== null) {
    await stepRate(Number(rate));
    return;
  }

  // A setting of the whole extension rather than of this page (D130), so it
  // is written a level up from `reader` - like the voice and its speed, the
  // panel's other two knobs that outlive the page they are set on. Every open
  // page repaints its underlines off the same write.
  const underline = button.getAttribute("data-underline");
  if (isUnderlineWeight(underline)) {
    adoptConfig(await writeConfig({ underline }));
    return;
  }

  const theme = button.getAttribute("data-theme");
  const font = button.getAttribute("data-font");
  const lineHeight = button.getAttribute("data-line-height");
  const align = button.getAttribute("data-align");
  const hyphens = button.getAttribute("data-hyphens");
  const paragraphs = button.getAttribute("data-paragraphs");
  const pictures = button.getAttribute("data-pictures");
  const layout = button.getAttribute("data-layout");
  const links = button.getAttribute("data-links");
  const markerColor = button.getAttribute("data-marker-color");
  const size = button.getAttribute("data-size");
  const measure = button.getAttribute("data-measure");

  /** @type {Partial<import("../lib/config.js").ReaderConfig>} */
  let patch = {};
  if (isTheme(theme)) patch = { theme };
  else if (isFont(font)) patch = { font };
  else if (isLineHeight(lineHeight)) patch = { lineHeight };
  else if (isAlign(align)) patch = { align };
  else if (isHyphens(hyphens)) patch = { hyphens };
  else if (isParagraphs(paragraphs)) patch = { paragraphs };
  else if (isPictures(pictures)) patch = { pictures };
  else if (isLayout(layout)) patch = { layout };
  else if (isLinks(links)) patch = { links };
  else if (isMarkColor(markerColor)) patch = { markerColor };
  else if (size !== null || measure !== null) {
    // Read first, because the buttons step from wherever the setting is now,
    // and another reader tab may have moved it since this one drew itself.
    const current = (await readConfig()).reader;
    if (size !== null) {
      patch = { fontSize: clamp(current.fontSize + Number(size), SIZE) };
    } else {
      patch = { measure: clamp(current.measure + Number(measure), MEASURE) };
    }
  } else return;

  // Applied from what was actually stored, not from what was asked for: at
  // either end of the scale the answer is "it did not move", and the buttons
  // should show that rather than pretend.
  adoptConfig(await writeConfig({ reader: patch }));
}

/**
 * @param {number} value
 * @param {{ min: number, max: number }} range
 * @returns {number}
 */
function clamp(value, range) {
  return Math.min(range.max, Math.max(range.min, value));
}

displayPanel?.addEventListener("click", (event) => void onDisplayPress(event));

/**
 * The bar's two disclosure buttons and their panels. One panel at a time:
 * the chrome must never stand two panels tall over an article, so opening
 * either one puts the other away.
 *
 * @param {HTMLElement | null} button
 * @param {HTMLElement | null} panel
 * @param {boolean} open
 */
function setPanel(button, panel, open) {
  if (button === null || panel === null) return;
  panel.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  // The page dims under whichever panel is open, and clears with the last.
  // The chrome needs no holding meanwhile: it is stuck to the window's top
  // in every view (D219, `.page-chrome` in page.css).
  if (panelScrim !== null) panelScrim.hidden = !anyPanelOpen();
  // A panel just opened is measured before anything has scrolled it.
  dressPanelMore();
  // The pairs are read again for the panel that lists them (D324): a model
  // downloaded on the settings page since the last look is a pair to choose.
  if (open && panel === displayPanel) void renderPairChoice();
}

/**
 * Whether an open panel has anything below its fold (D246), said at its
 * foot by the strip standing there (`.panel-more`, reader.css). The Aa
 * panel's thirteen rows outgrow a phone's window at Firefox for Android's
 * 125%, and the panel scrolled with nothing to say so: on Android the
 * browser's scrollbar is an overlay that fades, and on an e-ink panel a
 * fade is not there at all (Michał, 2026-09-18).
 *
 * Measured, never guessed: the rows' height moves with the text size, the
 * window's with the browser's own bars, and a row can come and go (the Type
 * row's Custom choice). So this is asked on every opening, every scroll of
 * a panel, every resize and every settings change.
 *
 * A menu that does not scroll at all is told so too (D394): its strip is
 * then a few pixels of air. That answer cannot chase itself - a menu that
 * fits with the tall strip fits with the low one, and one that scrolls with
 * the low strip scrolls with the tall one.
 */
function dressPanelMore() {
  for (const panel of [displayPanel, menuPanel]) {
    if (panel === null) continue;
    if (panel === menuPanel && !panel.hidden) {
      const fits = panel.scrollHeight - panel.clientHeight > 1 ? "false" : "true";
      if (panel.dataset["fits"] !== fits) panel.dataset["fits"] = fits;
    }
    const more = !panel.hidden && panel.scrollHeight - panel.scrollTop - panel.clientHeight > 1;
    const said = more ? "true" : "false";
    if (panel.dataset["more"] !== said) panel.dataset["more"] = said;
    // The strip is the panel's paper either way; it is a press only while
    // there is something below to bring up, and a stop on the way through
    // the rows only while it is a press.
    const foot = panelFoot(panel);
    const dead = !more;
    if (foot === null || foot.disabled === dead) continue;
    // A button disabled under the focus drops it on the body, and the next
    // Tab starts again from the top of the page: the panel's own button
    // takes it back, the way Escape hands it back from inside a panel.
    if (dead && document.activeElement === foot) (panel === displayPanel ? displayButton : menuButton)?.focus();
    foot.disabled = dead;
  }
}

/**
 * The strip at a panel's foot (`.panel-more`, reader.html).
 *
 * @param {HTMLElement} panel
 * @returns {HTMLButtonElement | null}
 */
function panelFoot(panel) {
  const foot = panel.querySelector(".panel-more");
  return foot instanceof HTMLButtonElement ? foot : null;
}

for (const panel of [displayPanel, menuPanel]) {
  if (panel === null) continue;
  panel.addEventListener("scroll", () => dressPanelMore(), { passive: true });
  // A press on the strip does what its chevron says (D247): it brings up
  // what stands below. One panel's worth of rows less the strip itself, so
  // the row the chevron stood over comes up whole instead of being stepped
  // past - and in one frame, because this is drawn on e-ink panels where a
  // smooth scroll is a smear.
  panelFoot(panel)?.addEventListener("click", () => {
    const foot = panelFoot(panel);
    const step = panel.clientHeight - (foot === null ? 0 : foot.offsetHeight);
    panel.scrollBy({ top: Math.max(step, panel.clientHeight / 2), behavior: "instant" });
  });
}
window.addEventListener("resize", () => dressPanelMore());

/**
 * A panel opening is one more tool taken in hand (D123, Michał's report:
 * pressing Aa with the pen out left both lit and both strips standing), so
 * it puts the pen away with its toolbar - the rule D113 gave the pen and the
 * voice, reaching the two disclosures. The voice is deliberately left alone:
 * the Aa panel is where its voice and its speed are steered from, and a
 * reading stopped by opening its own controls would be the panel undoing
 * itself. The panels sit at the head and the speech bar at the foot, so
 * unlike the pen's strip they never crowd each other.
 */
displayButton?.addEventListener("click", () => {
  const opening = displayPanel?.hidden === true;
  if (opening) setMarker(false);
  setPanel(menuButton, menuPanel, false);
  setPanel(displayButton, displayPanel, opening);
});

menuButton?.addEventListener("click", () => {
  const opening = menuPanel?.hidden === true;
  if (opening) setMarker(false);
  setPanel(displayButton, displayPanel, false);
  setPanel(menuButton, menuPanel, opening);
});

// The bookmark tab (Michał's design, after a mobileread request): fold the
// bar away, bring it back - a stored choice about the reading surface, so it
// rides the config like every appearance knob and survives the article.
// Folding closes the panels first: they live in the bar being folded, and a
// panel left open under a bar that is gone would be a curtain with no rod.
chromeTab?.addEventListener("click", async () => {
  const folding = !settings.reader.chromeHidden;
  if (folding) closePanels();
  adoptConfig(await writeConfig({ reader: { chromeHidden: folding } }));
});

function anyPanelOpen() {
  return displayPanel?.hidden === false || menuPanel?.hidden === false;
}

function closePanels() {
  setPanel(displayButton, displayPanel, false);
  setPanel(menuButton, menuPanel, false);
}

// An open panel yields to the page underneath (Michał's report, 2026-08-16):
// with the chrome stuck over the article, a panel left open is a curtain, and
// closing it must not cost a precise press on the button that opened it.
// `pointerdown`, the armed Delete's moment, so the press that closes the
// panel can also be the press that starts a selection. Presses inside the
// chrome are the panels' own business - the toggles' click handlers decide.
document.addEventListener("pointerdown", (event) => {
  if (!anyPanelOpen()) return;
  if (event.target instanceof Node && chromeBox !== null && chromeBox.contains(event.target)) return;
  closePanels();
});

// Escape closes the selection (D313), the cross's own act - but only when it
// has nothing nearer to close: an open panel, a dialog or a Delete that is
// asking each take the key first and keep the selection standing. Written
// before the two listeners that answer those, on purpose: listeners run in
// the order they were added, so this one still sees the panel open and the
// Delete armed, and steps aside.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !picking) return;
  if (library === null || library.hidden) return;
  if (anyPanelOpen() || armedDelete() !== null || document.querySelector("dialog[open]") !== null) return;
  closePick();
});

// Escape closes the panel the way it stands down the armed Delete - and hands
// the focus back to the bar if it was inside, rather than dropping it on the
// body for a keyboard to hunt from the top.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !anyPanelOpen()) return;
  const focus = document.activeElement;
  if (focus instanceof Node && displayPanel?.contains(focus) === true) displayButton?.focus();
  else if (focus instanceof Node && menuPanel?.contains(focus) === true) menuButton?.focus();
  closePanels();
});

librarySegments?.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const choice = target.closest("button[data-segment]")?.getAttribute("data-segment");
  if (choice === Segment.UNREAD || choice === Segment.READ) {
    segment = choice;
    // A different segment is a different list; page three of the old one
    // would be a position in a list no longer on screen.
    libraryPage = 1;
    void refreshLibrary();
  }
});

// Typing asks nothing yet (D173, Michał's call: until then the field filtered
// titles live and the button appeared with the box, so a ticked box could
// stand over a list that had never been asked about the texts): the list
// stands as it is until Search is pressed, and the button lights up
// meanwhile. An emptied box is the one exception - taking the question back
// needs no press: the deep results go and the whole list comes back at once.
// The field's cross (D306) is the same act in one press.
libraryFilter?.addEventListener("input", () => {
  if (libraryFilter === null) return;
  if (libraryFilter.value.trim().length === 0 && forgetLibrarySearch()) void refreshLibrary();
  updateSearchControls();
});

// Entering the field brings the line with the box for the saved texts
// (D315): the one moment it arrives - a deliberate press, with a phone's
// keyboard already on its way up - so nothing moves once words are typed.
libraryFilter?.addEventListener("focus", () => {
  searchEntered = true;
  showSearchOptions();
});

// Enter in the box is the button's press, whichever the scope - for hands
// that never leave the keys, and for the search key a phone keyboard shows.
libraryFilter?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  void pressLibrarySearch();
});

// The box changes the scope of the question on screen, not only of the next
// one (D173): ticked over a phrase worth scanning for it runs the deep
// search now, so it never stands over a list that was asked about titles
// alone; unticked it takes the results back to the titles' answer to the
// same words (the list under them narrowed to those at the press).
librarySearchToggle?.addEventListener("change", () => {
  if (librarySearchToggle?.checked === true) {
    if (isSearchableQuery(libraryFilter?.value ?? "")) void pressLibrarySearch();
  } else if (librarySearchShown()) {
    dismissLibrarySearch();
    void refreshLibrary();
  }
  updateSearchControls();
});

librarySearchGo?.addEventListener("click", () => void pressLibrarySearch());
updateSearchControls();

/**
 * A turned page starts at its top - snapped there, not glided, because on
 * e-ink every animation is a flash.
 *
 * @param {number} step
 */
async function turnLibraryPage(step) {
  libraryPage += step;
  await refreshLibrary();
  libraryRows?.scrollIntoView({ behavior: "instant", block: "start" });
}

libraryPrev?.addEventListener("click", () => void turnLibraryPage(-1));

libraryNext?.addEventListener("click", () => void turnLibraryPage(1));

// The order the list stands in (D330): chosen here, kept in the settings.
// The list starts over at its first page - the row that was fortieth is
// somewhere else now - and is drawn again by the settings landing
// (`adoptConfig`), the one road an order chosen in another tab takes too.
// A write that did not land puts the select back on the order that stands.
librarySort?.addEventListener("change", () => {
  const sort = librarySort.value;
  if (!isLibrarySort(sort) || sort === settings.librarySort) return;
  libraryPage = 1;
  void writeConfig({ librarySort: sort }).then(adoptConfig, () => {
    librarySort.value = settings.librarySort;
  });
});

// The filter by tags (D332). The door opens and shuts the drop-down. The
// field in it changes its rows and nothing else - the reading list is
// narrowed by a press on a tag, never by typing (D173) - and Enter there
// presses the first tag the letters found, which is what they were typed
// for. With a keyboard at hand the field takes the letters at once; a
// device a finger works is not handed its keyboard over the rows.
libraryTagsButton?.addEventListener("click", () => {
  if (tagPanelOpen) {
    closeTagPanel();
    return;
  }
  tagPanelOpen = true;
  renderTagFilter();
  if (libraryTagList !== null) libraryTagList.scrollTop = 0;
  if (libraryTagFind !== null && !libraryTagFind.hidden && navigator.maxTouchPoints === 0) libraryTagFind.focus();
});
libraryTagFind?.addEventListener("input", () => {
  renderTagFilter();
  if (libraryTagList !== null) libraryTagList.scrollTop = 0;
});
libraryTagFind?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing || libraryTagFind.value.trim().length === 0) return;
  event.preventDefault();
  const first = libraryTagList?.querySelector("input:not(:disabled)");
  if (first instanceof HTMLElement) first.click();
});
// The ways out of the drop-down that are not its button: Escape, a press
// anywhere else on the page, and the focus leaving it for another control.
// The arrow keys walk its field and rows, and from the button step in.
libraryTagPanel?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeTagPanel(true);
    return;
  }
  walkTagList(event, libraryTagFind, libraryTagList);
});
libraryTagsButton?.addEventListener("keydown", (event) => {
  if (!tagPanelOpen) return;
  if (event.key === "Escape") {
    event.stopPropagation();
    closeTagPanel(true);
  } else if (event.key === "ArrowDown") {
    const first = libraryTagFind !== null && !libraryTagFind.hidden ? libraryTagFind : libraryTagList?.querySelector("input:not(:disabled)");
    if (first instanceof HTMLElement) {
      event.preventDefault();
      first.focus();
    }
  }
});
document.addEventListener("pointerdown", (event) => {
  if (!tagPanelOpen) return;
  const target = event.target;
  if (target instanceof Node && (libraryTagPanel?.contains(target) === true || libraryTagsButton?.contains(target) === true)) return;
  closeTagPanel();
});
libraryTagPanel?.addEventListener("focusout", (event) => {
  // A press on a row's words takes the focus off for a moment before the
  // box has it: only a focus that went somewhere else shuts the drop-down.
  const to = event.relatedTarget;
  if (!(to instanceof Node)) return;
  if (libraryTagPanel.contains(to) || libraryTagsButton?.contains(to) === true) return;
  closeTagPanel();
});
libraryTagsClear?.addEventListener("click", () => void pressTagFilter(NO_TAG_FILTER, null));
libraryTagManage?.addEventListener("click", () => void onTagManagePress());
// The window was opened from the foot of a drop-down that shut as it
// opened, so the browser has nothing to hand the focus back to when the
// window closes: it goes to the Tags button, where the way in began - while
// the reading list still has a tag, and with it the button.
document.getElementById("tags-manage-dialog")?.addEventListener("close", () => {
  if (libraryTagsButton !== null && !libraryTagsButton.hidden) libraryTagsButton.focus();
});
libraryPickTags?.addEventListener("click", () => void onPickTagsPress());

// The selection (D152): Select opens it, the bar's cross closes it, and the
// ticks are dropped on the way out - closing means the mode is over, not
// that the choice is kept for a next time nobody can see. The rows are
// rebuilt either way, with or without their boxes. Focus follows the door:
// onto the cross on the way in (the button it stood on is gone), back onto
// the button on the way out.
libraryPickToggle?.addEventListener("click", () => {
  picking = true;
  picked = new Set();
  // The report of a backup would stand under the selection's own buttons.
  exportStatus("");
  void refreshLibrary().then(() => libraryPickClose?.focus());
});

libraryPickClose?.addEventListener("click", () => closePick());

// The way down to the export (D313): the section under the list is the
// export's one home - its buttons, its options, its report - and this is
// the selection's own door to it. By scrolling, not by a fragment: a
// fragment jump writes a history entry with no state of ours (the
// highlights page's link learned it first). Focus lands on the button the
// press is about.
libraryPickExport?.addEventListener("click", () => {
  document.getElementById("transfer")?.scrollIntoView({ behavior: "instant", block: "start" });
  exportButton?.focus({ preventScroll: true });
});

// The bar's Delete (D313): two presses on the same spot, the list's way -
// the first asks, the second deletes every ticked document.
libraryPickDelete?.addEventListener("click", () => {
  if (libraryPickDelete === null || picked.size === 0) return;
  if (libraryPickDelete.hasAttribute("data-armed")) void deletePicked();
  else armPickDelete();
});

// Select all over the rows it covers: the boxes on screen follow without
// a rebuild - the rows stand, only their ticks change.
libraryPickAll?.addEventListener("change", () => {
  if (libraryPickAll === null) return;
  picked = withAllPicked(picked, libraryShown.selectable, libraryPickAll.checked);
  for (const box of libraryRows?.querySelectorAll("input.library-pick") ?? []) {
    if (box instanceof HTMLInputElement) box.checked = picked.has(box.getAttribute("data-url") ?? "");
  }
  renderPickLine();
});

// One row's box, ticked by itself or through its title: the address joins
// or leaves the selection, and the furniture says so.
libraryRows?.addEventListener("change", (event) => {
  const box = event.target;
  if (!(box instanceof HTMLInputElement) || !box.classList.contains("library-pick")) return;
  const url = box.getAttribute("data-url") ?? "";
  if (url.length === 0) return;
  if (box.checked) picked.add(url);
  else picked.delete(url);
  renderPickLine();
});

// The highlights page's own furniture (D108), each piece the list's pattern
// repeated: typing filters from the first page, a turned page snaps to the
// rows' top (e-ink), and a press on a row goes through the one lookup - the
// buttons carry an index into what is rendered, never data of their own.
marksFilter?.addEventListener("input", () => {
  if (marksFilter === null) return;
  marksQuery = marksFilter.value;
  marksPage = 1;
  void refreshMarks();
});

/**
 * @param {number} step
 */
async function turnMarksPage(step) {
  marksPage += step;
  await refreshMarks();
  marksRowsList?.scrollIntoView({ behavior: "instant", block: "start" });
}

marksPrev?.addEventListener("click", () => void turnMarksPage(-1));

marksNext?.addEventListener("click", () => void turnMarksPage(1));

marksRowsList?.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest("button[data-row]");
  if (!(button instanceof HTMLButtonElement)) return;
  const row = marksOnScreen[Number(button.getAttribute("data-row"))];
  if (row === undefined) return;
  const act = button.getAttribute("data-act");
  if (act === "copy") void copyMarkRow(button, row);
  else if (act === "speak") void speakMarkRow(row, button);
  else if (act === "open") void openMarkRow(row);
  else if (act === "note") noteMarkRow(row);
  else if (act === "delete" || act === "delete-all") {
    // The two deletions ask first (D150): the list's own two presses, the
    // second one on the very spot the first one landed. The trash keeps that
    // promise by growing leftward from the column's right edge; the counted
    // words under the note hold their width the article's Delete way - the
    // question is shorter than the label, and a box that shrank to it would
    // leave the finger over paper (Michał's smoke, 2026-08-29).
    if (button.hasAttribute("data-armed")) void deleteMarkRow(button, row, act === "delete-all");
    else {
      if (act === "delete-all") button.style.minWidth = `${button.offsetWidth}px`;
      armDelete(button);
    }
  }
});

marksExportButton?.addEventListener("click", () => void exportMarksPage());

// The link over the rows leads to the export by scrolling, not by its
// fragment: a fragment jump writes a history entry with no state of ours,
// and the popstate that follows reads that as Back under the highlights -
// onto the list, which is where the press landed (Michał's smoke,
// 2026-08-29). The href stays for what a link is; focus lands on the button
// the link is about, the way a same-page link's does.
marksTransferLink?.addEventListener("click", (event) => {
  event.preventDefault();
  document
    .getElementById("marks-transfer")
    ?.scrollIntoView({ behavior: "instant", block: "start" });
  marksExportButton?.focus({ preventScroll: true });
});

// The progress of a fetch, closed, is not said again (D326): the fetch goes
// on, and its outcome is the next thing the notice says. A listener of its
// own, ahead of the one below, which reads what the notice stood for and
// then puts it away - by then the fetch has to know it was the reader's own
// hand, and not a turn to another text, that closed it.
noticeClose?.addEventListener("click", () => {
  if (noticeOffer === "install" && installing !== null) installing.quiet = true;
});

// The word about ordinary pages, closed, is not said again (D329), and
// nothing is stored: the pages stay as the sentence said they are. Another
// sentence closed while that word is owed makes room for it - in the next
// calm moment, as ever. A listener of its own for the reason above.
noticeClose?.addEventListener("click", () => {
  if (noticeOffer === "pages") pagesOwed = false;
  else if (pagesOwed) awaitInstallCalm();
});

// Closing the word about pages answers it (D279): the pages stay, by choice
// from here on, and the word is not said again. Closing the word about
// pictures answers that one the same way (D321): the pictures stay as they
// stand.
noticeClose?.addEventListener("click", () => {
  const answered = noticeOffer;
  // The word about the pair, closed, is not said over this document again
  // (D324, kept on its row since D327) - noted before the notice goes,
  // which brings the book's line back.
  if (answered === "pair") declinePair();
  hideNotice();
  if (answered === "layout") void answerLayout("paged");
  else if (answered === "pictures") void answerPictures();
  else if (answered === "list") void answerListWord();
  else if (answered === "cloud") void answerCloudWord();
});

noticeAct?.addEventListener("click", () => {
  if (noticeAct === null) return;
  // The way back the word about pages offers: scrolling, stored as the
  // hand's own choice.
  if (noticeOffer === "layout") {
    hideNotice();
    void answerLayout("scroll");
    return;
  }
  // The way back to the reading after a look at a picture's place (D319).
  if (noticeOffer === "place") {
    void returnToReading();
    return;
  }
  // The pair the text's language calls for (D324): the notice goes with
  // the press, and the pair is written the way the Aa panel's row writes it.
  if (noticeOffer === "pair") {
    const pair = noticeAct.dataset["pair"] ?? "";
    hideNotice();
    takePair(pair);
    return;
  }
  // The way back from the pair this document's own answer made the reader
  // take (D327).
  if (noticeOffer === "pair-back") {
    const pair = noticeAct.dataset["pair"] ?? "";
    hideNotice();
    leaveOwnPair(pair);
    return;
  }
  // The switch the word about ordinary pages names (D329), turned on.
  if (noticeOffer === "pages") {
    pagesOwed = false;
    hideNotice();
    void keepPagesToReader();
    return;
  }
  // The settings of the sync (D381), at their own place on the page.
  if (noticeOffer === "cloud") {
    setUpCloud();
    return;
  }
  // Deletions that wait for the reader (D407), at the page with Download.
  if (noticeOffer === "deletions") {
    openCloud(null);
    return;
  }
  // Cancel under the progress of a fetch (D326): the road stops at its
  // next step and says so; the notice stays for that sentence.
  if (noticeOffer === "install") {
    installing?.controller.abort();
    return;
  }
  if (noticeAct.hasAttribute("data-armed")) void removeNoticeMark();
  else {
    // The width held for "Sure?", the document-wide act's way: the question
    // is shorter than the words, and the second press must land where the
    // first one did.
    noticeAct.style.minWidth = `${noticeAct.offsetWidth}px`;
    armDelete(noticeAct);
  }
});

libraryRows?.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest("button[data-url]");
  if (!(button instanceof HTMLButtonElement)) return;
  const url = button.getAttribute("data-url") ?? "";
  if (url.length === 0) return;
  const kind = button.getAttribute("data-kind") ?? "article";

  // The press writes the step it takes (D102): one entry over the list, for
  // the way back to retrace. Only here - a book turning its own segments and
  // the popstate reopenings walk on entries that already exist. The list's
  // place goes with it (D313), for the same way back.
  keepListPlace();
  history.pushState(docState(kind === "book" ? "book" : "article", url), "");
  if (kind === "book") void openBook(url);
  else void openSaved(url);
});

// The armed Delete - a row's or the article's - stands down at any step away
// from it: a press elsewhere, focus moving on, Escape, and never on a clock.
// `pointerdown` rather than `click` so that the press that arms another
// Delete finds the previous one already disarmed when its own click handler
// runs.
document.addEventListener("pointerdown", (event) => {
  const armed = armedDelete();
  if (armed === null) return;
  if (event.target instanceof Node && armed.contains(event.target)) return;
  disarmDelete();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") disarmDelete();
});

document.addEventListener("focusout", (event) => {
  const armed = armedDelete();
  if (armed !== null && event.target === armed && event.relatedTarget !== armed) disarmDelete();
});

// The section's tabs (D387), and the note that the reader has been here:
// every press inside it, a tab or not, leaves it open where it is. Not the
// presses of a selection - the half it shows is its own.
transferSection?.addEventListener("click", (event) => {
  if (picking) return;
  transferTouched = true;
  const choice = event.target instanceof Element ? event.target.closest("button[data-transfer]")?.getAttribute("data-transfer") : null;
  if (choice !== "import" && choice !== "export") return;
  transferTab = choice;
  renderTransferTab();
});

exportButton?.addEventListener("click", () => void exportList());

// The selection's file buttons (D229): each ticked document as a file of
// its own, in the format the button names.
exportEpubButton?.addEventListener("click", () => void exportPickedDocuments("epub"));
exportMarkdownButton?.addEventListener("click", () => void exportPickedDocuments("markdown"));

importButton?.addEventListener("click", () => importInput?.click());

/**
 * One picker, two readers: the file itself says which it is (`importKind` -
 * name, then declared type, then the ZIP magic every EPUB opens with).
 * Whichever way it goes, the other reader's report goes quiet first: two
 * sentences about two different imports standing together would read as
 * one report.
 *
 * @param {File} file
 */
async function dispatchImport(file) {
  if (importBusy) return;
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const kind = importKind({ name: file.name, type: file.type, head });
  if (kind === "book" || kind === "markdown") {
    closeImportOffer();
    transferStatus("");
    await runBookImport(file, kind);
    return;
  }
  // A backup is read whole before its offer can say what it holds, and a
  // large one takes seconds on a slow device: the line says so at once, in
  // the place the offer will take, and the button waits - a picker closed
  // over a page that shows nothing reads as a file that was not taken. The
  // offer, or the reason there is none, replaces the line.
  closeImportOffer();
  bookImportStatus("");
  // The question about a book imported a moment ago goes with its report:
  // left under another file's offer it would read as part of that one.
  closeReplaceOffer();
  transferStatus(t("reader_import_reading", [file.name]));
  if (importButton instanceof HTMLButtonElement) importButton.disabled = true;
  try {
    await nextPaint();
    if (kind === "archive") {
      // A ZIP nobody has named: its directory says whether it is the list's
      // backup with pictures (D145) or a book - `articles.json` is the word.
      const bytes = new Uint8Array(await file.arrayBuffer());
      const entries = await listEntries(bytes).catch(() => []);
      if (entries.some((entry) => entry.name === BACKUP_ENTRIES.manifest)) {
        // The backup of everything (D213): the manifest is the word.
        await offerBackup(file, bytes, entries);
      } else if (entries.some((entry) => entry.name === ARTICLES_ENTRY)) {
        await offerArchive(file, bytes, entries);
      } else {
        transferStatus("");
        await runBookImport(file, "book");
      }
      return;
    }
    await offerImport(file);
  } catch {
    // The file could not be read at all - taken away, or too large for the
    // memory this device gives a page.
    closeImportOffer();
    transferStatus(describeError(ErrorCode.INTERNAL), "error");
  } finally {
    if (importButton instanceof HTMLButtonElement) importButton.disabled = false;
  }
}

importInput?.addEventListener("change", () => {
  if (importInput === null) return;
  const file = importInput.files?.[0];
  // Cleared so that the same file, picked again, fires this again.
  importInput.value = "";
  if (file !== undefined) void dispatchImport(file);
});

importRun?.addEventListener("click", () => void (pendingBackup !== null ? runBackup() : runImport()));

importCancel?.addEventListener("click", () => {
  // Cancel puts one device's copy aside; the next one's frame follows (D365).
  pendingBackup?.cloud?.settle({ end: "cancelled" });
  closeImportOffer();
  transferStatus("");
});

importReadingProgress?.addEventListener("change", sayCloudSize);

/**
 * The book import's own status line, in the transfer section with the
 * article import's report (`.status:empty` keeps it out of the flow while
 * it has nothing to say). Its own line rather than the shared one: this
 * one ticks per written part, and must not overwrite a standing report.
 *
 * @param {string} text
 * @param {"error"} [tone]
 */
function bookImportStatus(text, tone) {
  if (bookImportLine === null) return;
  bookImportLine.textContent = text;
  if (tone === undefined) delete bookImportLine.dataset["tone"];
  else bookImportLine.dataset["tone"] = tone;
}

/** One import at a time - the disabled button is the whole lock's UI. */
let importingBook = false;

/**
 * A file into the list as a book: an EPUB, or a Markdown text (D230) -
 * the same lock, the same line, the same report, with the words told
 * apart where a text is not a book.
 *
 * @param {File} file
 * @param {"book" | "markdown"} kind
 */
async function runBookImport(file, kind) {
  if (importingBook) return;
  importingBook = true;
  // A question about the import before this one is about a book that is
  // no longer "the one just imported".
  closeReplaceOffer();
  if (importButton instanceof HTMLButtonElement) importButton.disabled = true;
  const importing = (/** @type {string} */ part) =>
    kind === "markdown" ? t("reader_text_importing", part) : t("reader_book_importing", part);
  bookImportStatus(importing("1"));
  try {
    // Progress once per segment written and once per picture kept, not per
    // block - every repaint is a flash on e-ink, and those two are the
    // honest units of "saved so far".
    const importer = kind === "markdown" ? importMarkdown : importEpub;
    const outcome = await importer(file, ({ segments, pictures, bytes }) => {
      const part = Math.max(1, segments).toLocaleString();
      bookImportStatus(
        pictures === 0
          ? importing(part)
          : t("reader_book_importing_pictures", [part, pictures.toLocaleString(), megabytes(bytes)]),
      );
    });
    if (outcome.ok) {
      // With its pictures, where the file held any (D183): the one place
      // the space the book costs is said before its row is opened.
      const kept = outcome.book.pictures;
      bookImportStatus(
        [
          t("reader_book_added", outcome.book.title),
          kept === undefined
            ? ""
            : plural(kept.count, "reader_import_pictures", [megabytes(kept.bytes)]),
        ]
          .filter((sentence) => sentence.length > 0)
          .join(" "),
      );
      await refreshLibrary();
      void refreshBackupLine();
      cloudCopy.sendByItself();
      // Inside the lock: a second import started while the two texts are
      // being read would ask about a list that has moved on.
      await offerReplace(outcome.book).catch(() => undefined);
    } else {
      bookImportStatus(
        outcome.reason === "drm"
          ? t("reader_book_drm")
          : kind === "markdown"
            ? t("reader_markdown_unreadable")
            : t("reader_book_unreadable"),
        "error",
      );
    }
  } finally {
    importingBook = false;
    if (importButton instanceof HTMLButtonElement) importButton.disabled = false;
  }
}

/**
 * A whole book's prose as the marks count it, part by part
 * (`bookPartProse`) - what the rules of a book imported again compare and
 * carry by (`lib/book/replace.js`). A part that is not there reads as
 * empty.
 *
 * @param {BookMeta} book
 * @returns {Promise<string[][]>}
 */
async function wholeBookProse(book) {
  /** @type {string[][]} */
  const whole = [];
  for (let index = 0; index < book.segmentCount; index += 1) {
    whole.push((await bookPartProse(book.id, index)) ?? []);
  }
  return whole;
}

/**
 * The question standing under the import's report (D355), or null: the
 * copy just imported and the older copy it may take the place of. In this
 * page's memory and nowhere else - a page closed with the question open
 * has answered "keep both", which is what an import always did.
 *
 * @type {{ newer: BookMeta, older: BookMeta } | null}
 */
let replaceOffer = null;

function closeReplaceOffer() {
  replaceOffer = null;
  if (bookReplaceBox !== null) bookReplaceBox.hidden = true;
  if (bookReplaceSummary !== null) bookReplaceSummary.textContent = "";
}

/**
 * Asks whether the book just imported takes the place of the copy the list
 * already holds (D355) - only when there is exactly one other copy of the
 * same title and author and its text is the same (`sameNamed`, `sameText`).
 * Two older copies are nobody's to choose between, and a book that only
 * shares a name - another translation - is another book: neither is asked
 * about, and the import stays what it was.
 *
 * Both texts are read whole for the answer, which is why the name is asked
 * first: an import that meets no copy of its name reads nothing.
 *
 * @param {BookMeta} book the copy the import just wrote
 * @returns {Promise<void>}
 */
async function offerReplace(book) {
  if (bookReplaceBox === null || bookReplaceSummary === null) return;
  const named = sameNamed(book, await listBooks());
  const older = named.length === 1 ? named[0] : undefined;
  if (older === undefined) return;
  if (!sameText(await wholeBookProse(older), await wholeBookProse(book))) return;
  replaceOffer = { newer: book, older };
  bookReplaceSummary.textContent = t("reader_book_replace_offer", [
    older.title,
    new Date(older.addedAt).toLocaleDateString(uiLocale()),
  ]);
  bookReplaceBox.hidden = false;
}

/**
 * The press on "Replace the older copy" (D355). Everything the reader put
 * on the older copy reaches the new one first, and only then is the older
 * copy deleted - a write that fails half way leaves two copies, never
 * none:
 *
 *   1. the highlights and the note on the book, each highlight laid where
 *      its words stand in the new text (`reanchorMarks`, D223) and written
 *      the way a highlights file is (`marksImportPlan`) - one whose words
 *      are not found is kept for the Highlights page and counted;
 *   2. the reading position, carried by the paragraph that was being read
 *      (`carriedPosition`);
 *   3. the row: tags, the reader's own title, the read mark, the day the
 *      book joined the list (`carryBookRow`);
 *   4. the older copy, with its parts and pictures (`deleteBook`).
 *
 * Both rows are read again here: the question may have stood for a while,
 * and a copy deleted meanwhile leaves nothing to replace.
 */
async function runReplace() {
  const offer = replaceOffer;
  if (offer === null || importingBook) return;
  closeReplaceOffer();
  importingBook = true;
  if (importButton instanceof HTMLButtonElement) importButton.disabled = true;
  bookImportStatus(t("reader_book_replace_working"));
  try {
    const [newer, older] = await Promise.all([getBook(offer.newer.id), getBook(offer.older.id)]);
    if (newer === null || older === null) {
      bookImportStatus("");
      return;
    }
    const stood = await wholeBookProse(older);
    const came = await wholeBookProse(newer);

    const [marks, words, ownMarks, ownNote] = await Promise.all([
      getMarks(older.id),
      getDocNotePart(older.id),
      getMarks(newer.id),
      getDocNote(newer.id),
    ]);
    let lost = 0;
    if (marks.length > 0 || words.note !== undefined) {
      const laid = reanchorMarks(came, marks);
      lost = laid.lost;
      const plan = marksImportPlan(
        [
          {
            kind: "book",
            docId: newer.id,
            title: identityTitle(newer),
            author: newer.author,
            marks: laid.marks,
            // The note with the moment it was last changed (D358).
            ...words,
          },
        ],
        {
          articles: [],
          books: [newer],
          marks: new Map([[newer.id, ownMarks]]),
          notes: new Map(ownNote === undefined ? [] : [[newer.id, ownNote]]),
        },
      );
      if (planWrites(plan)) await putMarksRows(rowsOfPlan(plan));
    }

    const place = await getPosition(older.id);
    const carried = place === null ? null : carriedPosition(stood, came, place, newer.id);
    if (carried !== null) await putPosition(carried);

    const row = await carryBookRow(newer.id, older.id);
    if (row === null) throw new Error("a copy left the list during the replacement");
    await deleteBook(older.id);

    bookImportStatus(
      [
        t("reader_book_replace_done", row.title),
        ...unplacedNotes(lost > 0 ? [{ title: row.title, count: lost }] : []),
      ].join(" "),
    );
  } catch {
    // Said by what the list holds now, not by where the throw came from:
    // the delete's own transaction may have ended before a later write
    // failed, and "both copies are in the list" would then be untrue.
    const still = await getBook(offer.older.id).catch(() => offer.older);
    if (still === null) bookImportStatus(t("reader_book_replace_done", offer.older.title));
    else bookImportStatus(t("reader_book_replace_failed"), "error");
  } finally {
    importingBook = false;
    if (importButton instanceof HTMLButtonElement) importButton.disabled = false;
    await refreshLibrary();
    void refreshBackupLine();
  }
}

bookReplaceRun?.addEventListener("click", () => void runReplace());
bookReplaceKeep?.addEventListener("click", () => closeReplaceOffer());

segmentEarlierButton?.addEventListener("click", () => turnSegment(-1));
// The step under the text counts the text it leaves as finished (D209),
// before the turn so the count reads the stretch still on screen: arriving
// at the last line and reading on is what finishing is - the same count a
// page turned past the last one makes, read by pages.
segmentOnwardButton?.addEventListener("click", () => {
  countFinished();
  turnSegment(1);
});

// The contents' button in the page's foot (D278). The foot is where the
// hand that holds a phone rests - no tap there turns a page, for that
// reason - so a touch has to look like a press to open the sheet: alone, and
// lifted within a second (`meantPress`; never its size - the corner is
// pressed with a thumb). A press with no pointer behind it - a key, a screen
// reader - says so itself (`detail` of zero) and is never asked.
footToc?.addEventListener("click", (event) => {
  if (!meantPress(event.detail === 0 ? null : lastTap())) return;
  openTocDialog();
});
tocCloseButton?.addEventListener("click", () => closeTocDialog());
// To a click the backdrop is the dialog element itself - everything inside
// is covered by the header and the rows, which carry the padding.
tocDialog?.addEventListener("click", (event) => {
  if (event.target === tocDialog) closeTocDialog();
});
tocRows?.addEventListener("click", (event) => {
  const row = event.target instanceof Element ? event.target.closest("button") : null;
  if (!(row instanceof HTMLButtonElement) || row.dataset["index"] === undefined) return;
  const entry = docToc[Number(row.dataset["index"])];
  if (entry === undefined) return;
  closeTocDialog();
  jumpToTocEntry(entry);
});

// The dialog a picture is shown in (D318, D319) is `picture-gallery.js`'s;
// this page says what its foot's button does and what follows a close. A
// press on the picture or the paper closes it, the cross too, and so does
// Esc, which the engine answers by closing. Whichever it was, the entry the
// opening wrote is stepped off here, where every close arrives: a close
// that came from a step back finds the entry already left, and steps
// nowhere. The picture shown last is remembered with where the text stands,
// for a look opened again before the text has moved.
configureGallery({
  onInText: (place) => void showPictureInText(place),
  onClosed: (at) => {
    if (shown !== null) lastPicture = { url: shown.url, at, place: placeNow() };
    if (asPictureState(history.state) === null) return;
    pictureStep = true;
    history.back();
  },
});

bookNoteSettings?.addEventListener("click", () => goToSettings());
bookNoteSwitch?.addEventListener("click", () => takePair(bookNoteSwitch.dataset["pair"] ?? ""));
pairChoice?.addEventListener("change", () => {
  keepOwnPair(pairChoice.value);
  choosePair(pairChoice.value);
});

// The leavings of an import a closed tab cut short, taken out at the door:
// this page is the only one with a key to the database, so its opening is
// the only "start" there is (O18). Quiet on failure - orphans are invisible,
// and the next opening will try again.
void sweepOrphanSegments().catch(() => undefined);

/**
 * What the way back in the bar claims to lead to: the arrow's accessible
 * name (a whole sentence) and the word on the door under the article's last
 * line. The one step back varies its destination now that the highlights
 * page stands between rooms (D108); the labels follow the door that was
 * actually taken, and every plain render resets them to the list.
 *
 * @param {string} sentence
 * @param {string} room
 */
function setBackDoor(sentence, room) {
  if (toLibraryButton !== null) {
    toLibraryButton.title = sentence;
    toLibraryButton.setAttribute("aria-label", sentence);
  }
  const word = toLibraryEndButton?.querySelector("span");
  if (word !== undefined && word !== null) word.textContent = room;
}

/**
 * Whether the tab stands on an entry this page pushed for one of its views:
 * a document, the highlights, the copy's page.
 *
 * @param {unknown} [state]
 */
function ownEntry(state = history.state) {
  return asDocState(state) !== null || asMarksState(state) !== null || asCloudState(state) !== null;
}

/**
 * The bar's way back (D102, widened by D108): standing on an entry this page
 * pushed (`ownEntry`) leaving is a real step back,
 * the same step the browser's Back button, Alt+Left, a mouse's back button
 * and Android's back gesture take, so every one of them lands on the same
 * view (the popstate below does the showing). With no entry beneath - the
 * reader was pointed straight at a live page - the view just turns, and
 * history is left alone.
 */
function onBackPress() {
  hideNotice();
  if (ownEntry()) history.back();
  else void showLibrary();
}

/**
 * To the list however deep this page's own entries stand - a document under
 * the highlights under a document is still one walk to the same one room.
 * The walk is real history steps (the flag makes popstate keep stepping over
 * entries of ours), so the Back that follows still means "leave this page".
 * The list is found as it was left: this is the walk alone, which a deleted
 * document's page takes too.
 */
function walkToList() {
  hideNotice();
  if (ownEntry()) {
    unwindToList = true;
    history.back();
  } else void showLibrary();
}

/**
 * The doors named for the list - the menu's list row, the mark in the bar,
 * a room's list row, the button on the empty highlights page: the walk
 * above, to a list that starts over (D306). A search left standing over the
 * list is taken back on the way, field and all, so the door named "reading
 * list" opens the reading list and not the answer to a question asked
 * before the reading. A step back is the other way to the same room and
 * keeps the search (`onBackPress`, popstate): Back from a found document
 * lands on the results it was opened from, so the next one is a press away
 * and not a phrase typed again - the rule the highlights page keeps (D108).
 * Only from one of the other views: a room standing over the list itself
 * never left it.
 */
function leaveToList() {
  if (shown !== null || marksShown !== null || cloudOnScreen()) startListOver();
  walkToList();
}

// One way back, two doors: the arrow in the bar and the line under the
// article's last word.
for (const button of [toLibraryButton, toLibraryEndButton]) {
  button?.addEventListener("click", () => onBackPress());
}

/**
 * The browser walking its history over this page (D102): Back from an
 * article, Forward onto one again - by button, keyboard, mouse or the
 * system's own gesture, which is the whole point of writing entries at all.
 * A custom swipe was deliberately not built instead: a horizontal drag on
 * the text is the phrase-selection gesture (D80/D86), and the screen's edges
 * belong to the system.
 */
window.addEventListener("popstate", (event) => {
  // A picture over the window (D318) is read before anything else. The step
  // its own closing took shows nothing; a step taken while it stands - the
  // browser's Back, the system's gesture - closes it and stops there,
  // because the document under it never left; and a step onto an entry a
  // picture once wrote, with no picture to show for it, turns that entry
  // back into the document's and asks for nothing more.
  if (pictureStep) {
    pictureStep = false;
    return;
  }
  if (galleryOpen()) {
    closePicture();
    return;
  }
  const picture = asPictureState(event.state);
  if (picture !== null) {
    history.replaceState(underPicture(picture), "");
    return;
  }
  // A room over the reading (D243) is the first thing a step reads. Forward
  // into one opens it again; a step out of one takes it away and stops
  // there, because the view underneath never left - unless the room was
  // left FOR somewhere, which its menu's rows ask for on the way out.
  const room = asRoomState(event.state);
  if (room !== null) {
    openRoom(room.kind, room.section, true);
    // The entry may be older than the last press, which this tab has seen.
    pressAnswered();
    return;
  }
  const leavingFor = roomLeavingTo;
  roomLeavingTo = null;
  if (roomShown !== null) {
    closeRoom();
    if (afterRoom(leavingFor)) return;
    if (!unwindToList) {
      // The page of the sync is seen again only when the reader stays on
      // what the room stood over. Left for another view, it would count as
      // seen for a blink, and a report nobody has read would go (D396).
      followCloudCopy();
      return;
    }
  }
  const doc = asDocState(event.state);
  const quotes = asMarksState(event.state);
  const cloud = asCloudState(event.state);
  // Mid-walk to the list (the menu's list row over stacked entries, D108):
  // keep stepping while the entries are this page's own, and show the list
  // on the first one that is not.
  if (unwindToList) {
    if (ownEntry(event.state)) {
      history.back();
      return;
    }
    unwindToList = false;
    hideNotice();
    void showLibrary();
    return;
  }
  // Back or Forward onto a highlights visit (D108): the page as it stood -
  // `showMarks` without `fresh` keeps the filter and the page, so browsing
  // quote by quote does not retype its search.
  if (quotes !== null) {
    hideNotice();
    void showMarks(quotes.scope);
    return;
  }
  if (cloud !== null) {
    hideNotice();
    showCloud(cloud.over);
    return;
  }
  if (doc === null) {
    // Back under every entry this page pushed. The list is what lies there -
    // but only if another view is actually on screen: a fragment jump on the
    // list view (the transfer anchor) walks through here too, and rebuilding
    // the list over it would tear the jump away mid-scroll.
    const fromCloud = cloudOnScreen();
    if (shown !== null || marksShown !== null || fromCloud) {
      hideNotice();
      // A step back, so the list is found where it was left (D313).
      const back = showLibrary({ keepPlace: true });
      if (fromCloud) void back.then(() => cloudOpener?.focus({ preventScroll: true }));
    }
    return;
  }
  // Forward to a document - or a stale entry naming the one already on
  // screen, which asks for nothing.
  if (shown !== null && shown.url === doc.url) return;
  hideNotice();
  if (doc.kind === "book") void openBook(doc.url);
  else void openSaved(doc.url);
});

/**
 * The road to the settings, walked in this same tab (D139). It used to be
 * `openOptionsPage` - a tab of its own, so the article stayed on screen - and
 * on a phone that tab had no way back at all: no gesture, no arrow, and the
 * article to be dug out again through the menus (Michał's report,
 * 2026-08-24). A real navigation instead makes the settings a step in this
 * tab's walk, so every way back the platform offers - the system's back
 * gesture, the browser's Back, the settings page's own arrow (see
 * `options.js`) - pops the same entry and lands here, where the article and
 * the place in it come back from this page's own history entry (D102).
 *
 * The marker in the tab's own `sessionStorage` is the arrow's licence
 * (D140): only a tab that walked there from us has a reader entry behind
 * it, and the tab's own storage is the one store our pages share exactly
 * per-tab. The referrer was the first witness and read empty on both
 * engines - browsers carry referrers only between http(s) documents, and
 * an extension page's scheme is not one. A tab that refuses its storage
 * refuses the arrow; the walk itself still works.
 *
 * Two rooms are walked to: the settings, and since D141 the saved phrases
 * (Michał's call - two neighbouring menu rows must not speak two grammars,
 * and the reading place must stay one gesture away). The highlights row
 * needs no walk at all: the highlights are a view of this very page.
 *
 * Since D147 the walk goes through the background, like every other door
 * to a room of ours: the room's own tab is raised if one stands, and this
 * tab is turned to the room otherwise - which is the walk exactly, history
 * entry and all, since the background navigates this tab the way
 * `location.assign` did. What changes is the first case: a settings tab
 * already open no longer gets a twin. The marker is set before the message
 * either way; it is read only by a settings or phrases page arriving in
 * this tab, and one that arrives here always has this entry behind it. A
 * background mid-restart answers nothing - then the walk is made here, as
 * it was.
 *
 * @param {string} page
 * @param {typeof Message.OPEN_SETTINGS | typeof Message.OPEN_VOCABULARY} kind
 * @param {string} [section] a section of the page to land on, by its anchor
 *   (D192) - carried in the message, and on the fallback as the fragment
 */
function walkTo(page, kind, section) {
  try {
    sessionStorage.setItem(BACK_ROAD_KEY, "reader");
  } catch {
    // The arrow is an enhancement; history carries the gesture regardless.
  }
  const fragment = section === undefined ? "" : `#${section}`;
  void webext()
    .runtime.sendMessage(section === undefined ? { kind } : { kind, section })
    .catch(() => location.assign(webext().runtime.getURL(page) + fragment));
}

/**
 * The rooms of this extension, shown over the reading instead of walked to
 * (D243).
 *
 * The settings and the saved phrases are pages of their own and stay pages:
 * the browser's own Options button opens one, the popup and the bubble open
 * either, and both have to work with no reader anywhere. But walking to them
 * from here cost the full screen every single time - it belongs to the
 * document (the Fullscreen spec ends it in the unloading document cleanup
 * steps) and a walk is a new document, while the reader's own three views
 * keep it because they are three sections of one file. Michał, 2026-09-17,
 * after the 0.5.67 smoke: "theoretically it is one press, but every loss is
 * the picture rescaling and the browser's bar coming back (...) could they
 * not all work like those three?". They can: the page comes here, in a frame
 * of this document, and nothing navigates.
 *
 * The frame is built on opening and taken away on closing, never reused: a
 * frame's FIRST address rewrites its own initial entry, while every later one
 * adds an entry to this tab's history - so a frame thrown away leaves the
 * history exactly as clean as the reader's own views leave it, one entry per
 * opening, and the step back that every platform already offers is the way
 * out (`popstate` below). A framed page cannot walk anywhere by itself, so
 * its bar asks instead (`lib/room-frame.js`), and the asks are read here the
 * way a history entry is read: field by field, source and origin checked.
 */

/** Where each room's page lives, relative to the extension's root. */
const ROOM_PAGE = /** @type {const} */ ({
  settings: "options/options.html",
  vocab: "vocab/vocab.html",
});

/** Which room stands over the reading, or null while the reading has it. */
/** @type {import("../lib/room-frame.js").RoomKind | null} */
let roomShown = null;

/** The standing room's frame. @type {HTMLIFrameElement | null} */
let roomFrame = null;

/**
 * The settings left in the middle of a download or an import (D399): their
 * frame is out of sight and goes on with the work, because taking it away
 * would cut the work short without a word. Opened again, the settings are
 * this very frame, progress and all; once the work is over it is taken away
 * and its outcome is said under the bar (`roomWorkDone`). Only the settings
 * have such work, so there is one of these at most.
 *
 * @type {HTMLIFrameElement | null}
 */
let roomAside = null;

/** Whether this tab's history already carries the standing room's entry. */
let roomEntry = false;

/** The entry the standing room will write once its frame reports for duty. */
/** @type {{ kind: import("../lib/room-frame.js").RoomKind, section: string | undefined, replace: boolean } | null} */
let roomPending = null;

/** What the focus goes back to when the room goes. */
/** @type {HTMLElement | null} */
let roomOpener = null;

/**
 * What the standing room is left for - read by the step back: a view its own
 * menu named, or a press made outside it (D397), which `showPage` answers
 * from the reader's source - or, over a page that was reloaded with the room
 * standing (D398), what the reload has yet to show.
 *
 * @type {import("../lib/room-frame.js").RoomView | "press" | "load" | null}
 */
let roomLeavingTo = null;

/** Whether the step back out of the standing room is taken and not landed yet. */
let roomGoing = false;

/**
 * How long a frame has to report for duty before the room gives up on it.
 * Loading a page of our own from the package is a matter of milliseconds;
 * this is not a load budget but the one honest answer to a frame that will
 * never load at all - a policy that refuses it, a page that is not there.
 */
const ROOM_READY_MS = 2000;
let roomWatch = 0;

/**
 * A room opened over the reading. Whatever the reading had in hand is put
 * down first: the room takes the whole window, and a pen, a voice or a
 * bubble left armed underneath it would answer gestures nobody could see.
 * A walk did the same by ending this document; this has to do it on purpose.
 *
 * @param {import("../lib/room-frame.js").RoomKind} kind
 * @param {string} [section] where in the room to land (D192)
 * @param {boolean} [fromHistory] the step into an entry that already names
 *   this room - a forward step, or a reload standing on one; the entry is
 *   there, so none is written
 */
function openRoom(kind, section, fromHistory = false) {
  if (roomBox === null) {
    walkToRoom(kind, section);
    return;
  }
  const standing = roomShown !== null;
  closePanels();
  setMarker(false);
  stopReading();
  dismiss();
  if (!standing) {
    roomOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  // One room leading to the other: the frame that stood goes, or steps aside.
  putRoomAway();
  const address = webext().runtime.getURL(ROOM_PAGE[kind] + (section === undefined ? "" : `#${section}`));
  const kept = kind === "settings" ? roomAside : null;
  const frame = kept ?? document.createElement("iframe");
  if (kept === null) {
    // The room's own name, for whoever hears the frame rather than sees it.
    frame.title = t(kind === "settings" ? "settings" : "saved_phrases");
    frame.src = address;
  } else {
    roomAside = null;
    frame.inert = false;
    frame.removeAttribute("data-aside");
    // To the section asked for, within the page that stands there, and with
    // no entry of the frame's own in this tab's history.
    if (section !== undefined) frame.contentWindow?.location.replace(address);
  }
  // Read before the room shows: the room takes the window's scrollbar away
  // (D305), and what the reading's column measures now is what it must
  // keep. One room leading to the other finds the scrollbar already gone.
  const columnBefore = standing ? null : rootWidth();
  // Never a move of a frame that is there: moved, it would load anew.
  if (kept === null) roomBox.append(frame);
  roomFrame = frame;
  roomBox.hidden = false;
  if (columnBefore !== null) holdColumn(columnBefore);
  roomShown = kind;
  followCloudCopy();
  // Nothing behind the room answers a key either: the sheet covers the
  // reading, and a Tab that walked into the article under it would move a
  // focus ring nobody can see.
  dressRoomRest(true);
  roomEntry = fromHistory;
  roomGoing = false;
  roomPending = null;
  window.clearTimeout(roomWatch);
  frame.focus();
  if (fromHistory) return;
  // The entry is written when the frame reports for duty, not before: a
  // frame that never loads must not leave a step back written for a room
  // nobody can see. Until then the room is a sheet this page can take away.
  roomPending = { kind, section, replace: standing };
  if (kept !== null) {
    roomReported();
    return;
  }
  roomWatch = window.setTimeout(() => {
    if (roomShown !== kind || roomEntry) return;
    closeRoom();
    walkToRoom(kind, section);
  }, ROOM_READY_MS);
}

/**
 * The frame reported for duty: the room is real, so it gets its history
 * entry - a new one over the reading, or the standing room's own rewritten
 * when one room leads to the other, because the rooms are one layer over the
 * reading and a step back from either means the reading.
 */
function roomReported() {
  window.clearTimeout(roomWatch);
  const pending = roomPending;
  roomPending = null;
  if (pending === null || roomEntry) return;
  // With the press the tab has seen by now: a room is not an answer to one,
  // but a tab that wakes in it has to know a new press from that (D401).
  const state = withPress(roomState(pending.kind, pending.section), sourceAt);
  if (pending.replace) history.replaceState(state, "");
  else history.pushState(state, "");
  roomEntry = true;
}

/**
 * The room taken away, leaving the view it stood over exactly as it was -
 * this document never left, which is the whole point. The focus goes back to
 * whatever opened the room.
 */
function closeRoom() {
  window.clearTimeout(roomWatch);
  roomPending = null;
  roomShown = null;
  roomEntry = false;
  putRoomAway();
  if (roomBox !== null) roomBox.hidden = true;
  // The scrollbar is back with the room gone, and takes its own width again.
  document.documentElement.style.removeProperty("--room-gutter");
  dressRoomRest(false);
  const opener = roomOpener;
  roomOpener = null;
  if (opener !== null && opener.isConnected) opener.focus();
  // What a fetch had to say while the room stood over the reading.
  awaitInstallCalm();
}

/**
 * The standing room's frame taken out of the page - or, in the middle of a
 * download or an import, put out of sight where it stands (D399). The focus
 * leaves it either way: kept in a frame nobody sees, it would take the keys
 * that turn the pages.
 */
function putRoomAway() {
  const frame = roomFrame;
  roomFrame = null;
  if (frame === null) return;
  if (!roomAtWork(frame)) {
    frame.remove();
    return;
  }
  frame.blur();
  frame.inert = true;
  frame.setAttribute("data-aside", "");
  roomAside = frame;
}

/**
 * The work of the settings put aside is over (D399): their frame goes, and
 * the sentence the work ended on is said under the bar, the way a fetch of
 * the reader's own ends (D326) - at once, or in the first calm moment.
 *
 * @param {string} said
 */
function roomWorkDone(said) {
  roomAside?.remove();
  roomAside = null;
  if (said !== "") endInstalling(said, false);
}

/**
 * Whether taking this frame away would cut short something it is in the
 * middle of - a model on its way to the device, a dictionary being read in
 * (D397). Asked with the browser's own question for a tab about to close:
 * the settings already answer that one (`beforeunload` in `options.js`), and
 * a second rule here would have to be kept in step with it.
 *
 * @param {HTMLIFrameElement} frame
 * @returns {boolean}
 */
function roomAtWork(frame) {
  try {
    return frame.contentWindow?.dispatchEvent(new Event("beforeunload", { cancelable: true })) === false;
  } catch {
    // A frame that never loaded is the browser's error page, and not ours
    // to ask: nothing of ours is at work in it.
    return false;
  }
}

/** The width the page is laid out in: the window's, less its scrollbar. */
function rootWidth() {
  return document.documentElement.getBoundingClientRect().width;
}

/**
 * The reading's column kept at its width under a standing room (D305): the
 * stylesheet takes the window's scrollbar away with the room shown, the
 * page grows by the scrollbar's width, and that width is handed back as
 * padding - so the text under the room is not wrapped anew, the page count
 * is not cut again (`settlePage` watches the body's box), and the reading
 * is found where it was left. Measured rather than assumed: a scrollbar's
 * width is the system's, a fraction of a pixel at some zooms, and nothing
 * at all where scrollbars are drawn over the page or the paged layout has
 * already put the scroller away.
 *
 * @param {number} before the page's width before the room showed
 */
function holdColumn(before) {
  const gutter = Math.max(0, rootWidth() - before);
  document.documentElement.style.setProperty("--room-gutter", `${gutter}px`);
}

/**
 * The rest of the page put out of reach while a room stands over it, and
 * given back when it goes: `inert` on everything of ours but the room, so
 * the keyboard and the screen reader stay inside the frame. A browser that
 * does not know the attribute ignores it, and the sheet still covers the
 * reading.
 *
 * @param {boolean} away
 */
function dressRoomRest(away) {
  for (const node of document.body.children) {
    if (node !== roomBox) node.toggleAttribute("inert", away);
  }
}

/**
 * The room's own way out - its bar's arrow - taken as the step back the
 * system's gesture takes, so both land in one place. With no entry written
 * yet there is nothing to step over, and the sheet is simply taken away.
 */
function leaveRoom() {
  roomGoing = roomEntry;
  if (roomEntry) {
    history.back();
    return;
  }
  // No entry to step over - a frame that has not reported yet. The room is
  // taken away here, and whatever it was left for happens right away rather
  // than waiting for a step that will never come.
  const leavingFor = roomLeavingTo;
  roomLeavingTo = null;
  closeRoom();
  if (!afterRoom(leavingFor)) followCloudCopy();
}

/**
 * What a room was left FOR, done once it is gone: nothing at all for the
 * plain way out, because the view underneath never left - and otherwise the
 * row its menu pressed, answered in the reader's own grammar (D108, D243),
 * or the press made in another tab, answered as if no room had stood (D397),
 * or the page's own load, when a reload found the room standing (D398).
 *
 * @param {import("../lib/room-frame.js").RoomView | "press" | "load" | null} leavingFor
 * @returns {boolean} whether the leaving was answered here
 */
function afterRoom(leavingFor) {
  if (leavingFor === "press" || leavingFor === "load") {
    void showPage(leavingFor === "load");
    return true;
  }
  if (leavingFor === "library") {
    leaveToList();
    return true;
  }
  if (leavingFor === "marks") {
    hideNotice();
    const scope = shown === null ? null : shown.url;
    history.pushState(marksState(scope), "");
    void showMarks(scope, { fresh: true });
    return true;
  }
  if (leavingFor === "cloud") {
    // The room may have been opened over that very page, which never left -
    // but the connection may have been made or ended in the room meanwhile.
    if (cloudOnScreen()) {
      followCloudCopy();
      void cloudCopy.refresh();
    } else openCloud(menuButton);
    return true;
  }
  return false;
}

/**
 * The walk this room replaced (D139/D141), kept for the one case that has to
 * survive a frame: no room box in the markup, or a frame that never loaded.
 *
 * @param {import("../lib/room-frame.js").RoomKind} kind
 * @param {string} [section]
 */
function walkToRoom(kind, section) {
  if (kind === "settings") walkTo(ROOM_PAGE.settings, Message.OPEN_SETTINGS, section);
  else walkTo(ROOM_PAGE.vocab, Message.OPEN_VOCABULARY);
}

// What a framed room asks for. Only the standing frame's own window is heard,
// and only from this extension's origin: `message` is a doorway anything can
// knock on, and the ask is validated field by field (`lib/room-frame.js`).
window.addEventListener("message", (event) => {
  const aside = roomAside !== null && event.source === roomAside.contentWindow;
  if (!aside && (roomFrame === null || event.source !== roomFrame.contentWindow)) return;
  if (event.origin !== location.origin) return;
  const ask = asRoomRequest(event.data);
  if (ask === null) return;
  if (ask.act === "done") {
    // On screen, the settings say it themselves.
    if (aside) roomWorkDone(ask.said);
    return;
  }
  // Nobody presses anything in a room that is out of sight.
  if (aside) return;
  if (ask.act === "ready") {
    roomReported();
    return;
  }
  if (ask.act === "close") {
    leaveRoom();
    return;
  }
  if (ask.act === "view") {
    // A room's menu naming one of the reader's own views: the step back
    // takes the room away first, and the view is shown where that step
    // lands - so the history keeps the grammar the reader's own rows keep.
    roomLeavingTo = ask.view;
    leaveRoom();
    return;
  }
  openRoom(ask.room, ask.section);
});

/**
 * @param {import("../lib/protocol.js").SettingsSection} [section] where on the
 *   page to land (D192) - the top when nothing is named
 */
function goToSettings(section) {
  openRoom("settings", section);
}

// The reader-tab bookkeeping, both halves (D139/D140): this tab is the
// reader for exactly as long as the reader is what it shows. Signed in on
// every arrival - the first load and every return through history, the
// back/forward cache included, which is why `pageshow` and not a plain run -
// and signed out on every way out (`pagehide`): the settings walk, a link
// followed, the tab closing. So the popup's rows raise a real reader, never
// whatever this tab became. A sign-out the browser drops mid-departure is
// caught one floor down anyway: the background verifies the stored id
// against `runtime.getContexts` before raising it (`reader-tab.js`), and
// the same witness adopts a reader this bookkeeping never met.
window.addEventListener("pageshow", () => {
  void webext()
    .tabs.getCurrent()
    .then((tab) => (typeof tab?.id === "number" ? writeReaderTab(tab.id) : undefined))
    .catch(() => undefined);
});
window.addEventListener("pagehide", () => {
  void writeReaderTab(null).catch(() => undefined);
});

// The mark in the bar is the way to the reading list from every view of this
// page (D304): the menu's list row without the menu, so it takes the same
// steps back through this page's own entries. On the list itself the press
// only brings the list's top into view, which is what a press on a name in
// the corner means everywhere: the rows are not read again, so a selection
// or a filter standing over them stays. The panels go away first - the mark
// stands inside the bar, where a press is not an outside press.
brandButton?.addEventListener("click", () => {
  closePanels();
  if (library !== null && !library.hidden) scrollTo(0, 0);
  else leaveToList();
});

// The menu's rows, each putting the menu away when pressed: a hallway is for
// passing through, and every one of them leaves this tab standing - coming
// back must not find the hallway still open. The list row turns this page's
// own view, the same act as the arrows around the article. The phrases row
// goes through the background exactly as the popup's does (`vocab-tab.js`):
// the saved phrases are one tab, and a message is what raises it rather than
// opening a copy - while the article here stays where it was scrolled to.
// The contents row (D117): the same dialog the book pagers open, reached
// from the bar that is always on screen - the pagers scroll away with the
// text, the bar does not.
navToc?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  openTocDialog();
});

// The search row (D119): the dialog over whatever document is on screen.
navSearch?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  openDocSearch();
});

navLibrary?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  leaveToList();
});

// The pictures row (D145) keeps the panel open: what it starts is watched
// from where it was started - the row is the progress and the stop.
navPictures?.addEventListener("click", () => {
  void onPicturesPress();
});
// The line under the header (D231) presses the same act as the menu's row:
// one handler, one state, two places to meet it - except over pictures
// that are kept and hidden (D318), where the line counts them and its press
// shows them (D319).
picturesOfferButton?.addEventListener("click", () => {
  if (picturesLineLooks) void openGallery();
  else void onPicturesPress();
});

// The pictures of the document, looked through one at a time (D319).
navGallery?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  void openGallery();
});

// The export rows (D229) keep the panel open like the pictures row: the
// line under the pressed row is where the report lands.
navExportEpub?.addEventListener("click", () => {
  void onExportPress("epub");
});
navExportMarkdown?.addEventListener("click", () => {
  void onExportPress("markdown");
});

// The highlights row (D108): over a document it opens that document's own
// quotes, over the list everybody's - one view either way, told apart by the
// scope in the entry it pushes (a real step, like a row press writes, so
// Back retraces it). A menu visit is a fresh one: filter and page start over.
navMarks?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  hideNotice();
  const scope = shown === null ? null : shown.url;
  history.pushState(marksState(scope), "");
  void showMarks(scope, { fresh: true });
});

// The page of the copy in the reader's cloud (D370), by the menu's row and
// by the list's two doors (D383), which lead to the settings while there is
// no such page. The keyboard goes back to the menu's button from the first:
// its row is put away.
navCloud?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  openCloud(menuButton);
});
libraryCloudLink?.addEventListener("click", () => onCloudDoor(libraryCloudLink));
cloudSettings?.addEventListener("click", setUpCloud);
libraryCloudDoor?.addEventListener("click", () => onCloudDoor(libraryCloudDoor));

// The document's note row (D282), the act beside the note under the title
// (D284) and the note act on the document's highlights page: three doors to
// one dialog over the same row.
navNote?.addEventListener("click", () => onDocNotePress());
docNoteEdit?.addEventListener("click", () => onDocNotePress());
docNoteAdd?.addEventListener("click", () => onDocNotePress());
marksDocNoteEdit?.addEventListener("click", () => onMarksDocNotePress());

// The tags row (D331) and the act beside the tags under the title; the
// dialog's own wiring is `tags-dialog.js`.
navTags?.addEventListener("click", () => void onTagsPress());
docTagsEdit?.addEventListener("click", () => void onTagsPress());
docTagsAdd?.addEventListener("click", () => void onTagsPress());

// The rename row (D307) and its dialog.
navTitle?.addEventListener("click", () => onTitlePress());
titleSaveButton?.addEventListener("click", () => onTitleSave(titleField?.value ?? ""));
titleRestoreButton?.addEventListener("click", () => onTitleSave(""));
titleCancelButton?.addEventListener("click", () => closeTitleDialog());
titleCloseButton?.addEventListener("click", () => closeTitleDialog());
// Esc closes a native dialog on its own; ours is only to drop the target.
titleDialog?.addEventListener("close", () => {
  titleTarget = null;
});
// A click on the dialog element itself hit the backdrop (the note's tell).
titleDialog?.addEventListener("click", (event) => {
  if (event.target === titleDialog) closeTitleDialog();
});
// Enter saves - a title is one line, and the field has no other use for
// the key - unless it closes a word an input method is still composing.
titleField?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    onTitleSave(titleField.value);
  }
});

navVocabulary?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  // The settings row's walk, not the popup's raise (D141): a message used to
  // bring the one phrases tab forward, and the article was left behind with
  // no way back - two neighbouring rows, two grammars (Michał's report). The
  // popup and the settings menu keep raising: no reading place stands behind
  // them. Since D243 the row opens the phrases HERE, in a frame of this
  // document, so the visit costs neither the reading's place nor the full
  // screen; the walk stays underneath it as the fallback (`walkToRoom`).
  openRoom("vocab");
});

navSettings?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  goToSettings();
});

// The full-screen row (D180). Firefox for Android folds its address bar
// only under a finger scrolling down and brings it back with every scroll
// up - and never moves it for the page keys an e-reader turns pages with
// (`NestedGeckoView` hands the toolbar touch moves and nothing else), so on
// a Boox the bar stood over the article for good (Michał's photo,
// 2026-09-04). The Fullscreen API is the one door a browser leaves open to
// a page: Fenix takes its toolbar and Android's status bar away and gives
// them back on Back, a desktop on Esc. The request has to ride a press of
// the reader's own - a browser refuses one made on load - so the row is the
// whole mechanism: no setting remembers the choice, and a reloaded tab asks
// again. The root, not the body, so the fixed bars keep their viewport.
// Hidden where the browser has no full screen to give (the API absent, or
// switched off); a request refused after that is the browser's word in its
// own console, and nothing the page could add to.
if (navFullscreen !== null) navFullscreen.hidden = !document.fullscreenEnabled;
navFullscreen?.addEventListener("click", () => {
  setPanel(menuButton, menuPanel, false);
  if (document.fullscreenElement !== null) void document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
});

// The bar's own full-screen tool (D195, Michał's ask for the Boox), the one
// every page wears since D220 (`lib/fullscreen-tool.js`): the request
// inside the press, the open panel put away first, the name and the room
// following the browser and the row - in every view, the list's included,
// on every platform. It no longer folds the bar (D220): the bar stays, and
// the ribbon folds it on its own.
refreshFullscreenTool = armFullscreenTool(fullscreenTool, closePanels);

keepButton?.addEventListener("click", () => void onKeepPress());
removeEndButton?.addEventListener("click", () => void onRemovePress(removeEndButton));
markReadEndButton?.addEventListener("click", () => void onMarkReadPress());
// The menu's two acts on the document (D272) are the buttons' own handlers.
// Neither press puts the menu away: the read mark's changed row is its
// report, and Delete's first press turns the row into the question that the
// second press - on the same spot - answers.
navMarkRead?.addEventListener("click", () => void onMarkReadPress());
navDelete?.addEventListener("click", () => void onRemovePress(navDelete));

// Search in the open document (D119). The module keeps the dialog, the scan
// and the held results; this page owns the landing, which is the quotes' and
// the contents' own road: the part on screen by scroll alone, another part
// through `openBook` with the hit riding as the target.
configureDocSearch({
  doc: () => shown,
  root: contentRoot,
  // Chapters only: a place (D271) is a stretch of the book named by its
  // first words, and over a group of hits it would be the division we keep
  // to ourselves, said in another dress.
  toc: () => docToc.filter((entry) => !isPlace(entry)),
  onJump: (hit, folded) => {
    if (shown === null) return;
    /** @type {SearchTarget} */
    const target = {
      segmentIndex: hit.segmentIndex,
      block: hit.block,
      from: hit.from,
      to: hit.to,
      folded,
    };
    if (shown.origin === "book" && hit.segmentIndex !== shown.segmentIndex) {
      void openBook(shown.url, hit.segmentIndex, target);
      return;
    }
    // The landing is a reading position like any scroll's, written at once
    // so a tab closed right after the jump reopens on the found place. (A
    // live page has no row to write, and the save itself knows that.)
    if (scrollToSearchHit(target)) savePositionNow();
  },
});

// Search through the reading list (D119). The module keeps the snapshot,
// the cursor and the rows; this page owns the two ways out of a result -
// both the very road a list row's press takes, history entry included, so
// Back from a found place is the same step back as from any opened row.
configureLibrarySearch({
  onOpen: (kind, url, target) => {
    hideNotice();
    keepListPlace();
    history.pushState(docState(kind, url), "");
    if (kind === "book") void openBook(url, target?.segmentIndex, target);
    else void openSaved(url, target);
  },
  onOpenSearch: (kind, url, query) => {
    hideNotice();
    keepListPlace();
    history.pushState(docState(kind, url), "");
    const opened = kind === "book" ? openBook(url) : openSaved(url);
    // The document's own dialog opens over the landing, the phrase already
    // in it - the list's "and m more" is a door into the full search.
    void opened.then(() => openDocSearch(query));
  },
});

// Reading aloud (D87). The module keeps the place and the voice; this page
// owns the two things a reader can see - the bar and the button - and hears
// about every change in one callback.
configureReading({
  article: () => article,
  // How far down the window the stuck chrome reaches (D93): a sentence under
  // it is covered paper, not visible text, and the voice must neither start
  // on one nor park the spoken line beneath the bar. The same line the
  // position save reads under, measured by the same function.
  fold: textFold,
  // Read by pages (D233), the spoken line is kept on screen by turning to
  // its page, not by scrolling it into a band - the page it is on stays
  // exactly as it stands until the voice leaves it.
  reveal: revealOnPage,
  onChange: showSpeechBar,
  // The engine refusing is the one thing reading aloud can do that leaves
  // nothing on screen to explain itself, so it is said in the page's own
  // notice line rather than in a bar that has just disappeared.
  onFail: () => showNotice(t("reader_speech_failed")),
  // The same line for the one refusal that is ours, not the engine's (D155):
  // the device has voices, and none of them reads this language offline.
  onNoVoice: () => showNotice(t("speech_no_offline_voice")),
  // The end of the text on screen is not the end of a long book (D274).
  onFinished: carryReadingOn,
});

/**
 * A press with a pointer leaves no focus behind on the buttons that steer the
 * voice. While the reading is on, the space bar belongs to the reading - and a
 * transport button still holding focus from a click would swallow it and press
 * itself instead. That is exactly what happened: after Forward was clicked,
 * every space bar stepped another sentence.
 *
 * A press from the keyboard keeps its focus, because that is how the button
 * was reached and the ring is how somebody knows where they are. `detail` is
 * what tells them apart - zero for a click the keyboard produced, one or more
 * for a real pointer.
 *
 * @param {string} id
 * @param {(keyboard: boolean) => void} act told which kind of press it was
 */
function onSpeechPress(id, act) {
  document.getElementById(id)?.addEventListener("click", (event) => {
    const keyboard = event.detail === 0;
    if (!keyboard && event.currentTarget instanceof HTMLElement) {
      event.currentTarget.blur();
    }
    act(keyboard);
  });
}

/**
 * The speaker in the bar at the top is the switch, and the bar at the bottom
 * is the transport (D227). Lit, the voice is on - reading or paused - and a
 * press on it lit turns the voice off, the way the pen beside it pressed again
 * puts the pen down. Pause and resume live on the transport and on the space
 * bar; a third copy of them up here, far from the thumb on a phone, left a lit
 * speaker over silence (Michał, 2026-09-15: the speaker pressed, the bar
 * saying Resume).
 *
 * A start from the keyboard hands the focus to the transport's Pause. The
 * button pressed keeps the focus otherwise (`onSpeechPress`), and a focused
 * button answers the space bar by pressing itself (`lib/reader/keys.js`) -
 * which, with the speaker now a switch, would make the first space bar after a
 * keyboard start stop the reading instead of pausing it. On the transport the
 * space bar means what it means in every player.
 *
 * @param {boolean} keyboard
 */
function onListenPress(keyboard) {
  if (readingState() !== "off") {
    stopReading();
    return;
  }
  startReading();
  // Only when the voice really started: an engine that refused, or a language
  // no voice on this device reads offline, leaves no bar to stand on.
  if (keyboard && readingState() !== "off") speechPlayButton?.focus();
}

onSpeechPress("listen", onListenPress);
onSpeechPress("speech-play", () => toggleReading());
onSpeechPress("speech-stop", () => stopReading());
onSpeechPress("speech-back", () => skipSentence(-1));
onSpeechPress("speech-forward", () => skipSentence(1));

voiceChoice?.addEventListener("change", () => {
  if (voiceChoice === null) return;
  // The whole map is written back (see `writeConfig`), which is what lets the
  // first line remove the entry rather than store an empty choice. The key is
  // the article's language, so a German article read inside an en-pl pair
  // remembers its German voice without disturbing the pair's.
  const key = primaryLanguage(speechLang());
  const map = { ...settings.ttsVoices };
  if (voiceChoice.value === "") delete map[key];
  else map[key] = voiceChoice.value;
  void writeConfig({ ttsVoices: map }).then(adoptConfig);
});

/**
 * The keys a hand at a desk already knows, and **only while the voice is
 * reading**. That last part is the whole design: the space bar is how a page
 * is read on a desktop, and taking it away from somebody who is not listening
 * would be this feature reaching outside itself. While the bar is up the page
 * scrolls itself anyway, so the key is free to mean what it means in every
 * player.
 *
 *   space          pause, and press again to carry on
 *   left / right   a sentence back, a sentence on (the bar's own arrows)
 *   < / >          slower, faster (the step the panel's buttons take)
 *
 * Which press is ours is decided in `lib/reader/keys.js`, where it can be
 * tested: it was wrong twice, and both times because of what it said no to.
 *
 * @param {KeyboardEvent} event
 */
function onSpeechKey(event) {
  if (readingState() === "off") return;

  const target = event.target instanceof HTMLElement ? event.target : null;
  const action = speechAction({
    key: event.key,
    alt: event.altKey,
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    tag: target?.tagName ?? "",
    editable: target?.isContentEditable ?? false,
  });
  if (action === null) return;

  if (action === "toggle") toggleReading();
  else if (action === "back") skipSentence(-1);
  else if (action === "forward") skipSentence(1);
  else void stepRate(action === "slower" ? -TTS_RATE.step : TTS_RATE.step);

  // Only now, and only for a press that meant something: the space bar keeps
  // scrolling and the arrows keep doing whatever they do, right up until the
  // voice is reading.
  event.preventDefault();
}

document.addEventListener("keydown", onSpeechKey);

// A tab going away mid-sentence has to take the voice with it: the queue
// behind `speechSynthesis` belongs to the browser, not to this page, and an
// utterance left in it goes on talking over a closed tab. The rows' quote
// speech rides the same queue and leaves the same way.
window.addEventListener("pagehide", () => {
  stopReading();
  stopMarkSpeech();
});

// The engine's voice list arrives on its own schedule - after first paint on
// most platforms, never at all on some (Android speaks anyway, see
// `lib/tts.js`). The bare API question, not `canSpeak`: the listener watches
// the engine, and the rows it redraws follow the settings (`applySpeech`).
if (speechSupported()) speechSynthesis.addEventListener("voiceschanged", renderVoiceChoice);

// The settings can change in another reader tab, and the language pair on the
// settings page. Reading the whole thing back is cheaper than working out which
// half moved.
onStorageChanged((changes, area) => {
  if (area !== "local" || changes[CONFIG_KEY] === undefined) return;
  void readConfig().then(adoptConfig);
});

void readConfig().then(adoptConfig);

// The platform, for the word about ordinary pages (D329): asked once. A
// pair cannot arrive before a press, and the answer is in long before one.
void platformOs().then((os) => {
  platform = os;
});

// Two ways in, and they are the same question. On load, because the reader was
// probably just opened by the button; on a change to the session key, because
// the button was pressed again while this tab was already standing here.
onStorageChanged((changes, area) => {
  if (area !== "session") return;
  if (changes[READER_SOURCE_KEY] === undefined) return;
  void showPage();
});

// The popup's one question, and the reader's whole answer: "I am the reader".
// The popup then hides the per-site switch and the reader button - there is no
// site here to switch off, and no page behind this one to read. `grab-page` is
// deliberately not answered: the reader is never a source, and `readInReader`
// refuses to point it at itself anyway.
webext().runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (asPageRequest(message)?.kind !== Message.PAGE_INFO) return false;
  sendResponse(ok({ reader: true }));
  return false;
});

// Footnotes (mobileread request, accepted plan): a book's noterefs arrive as
// `a[data-note]` - the note's text resolved at import (import-book.js), no
// href, no navigation. A press opens the text in a small popover beside the
// mark; the next press, a press anywhere else, or Escape takes it away.
// One popover, reused - created on first use, filled through textContent
// alone, absolutely positioned so it rides the document with its mark.

/** @type {HTMLElement | null} */
let notePopover = null;
/** The mark the popover stands by; its aria-expanded is the state. */
/** @type {Element | null} */
let noteMarkShown = null;

function hideNotePopover() {
  if (notePopover !== null) notePopover.hidden = true;
  noteMarkShown?.setAttribute("aria-expanded", "false");
  noteMarkShown = null;
}

/** @param {Element} mark */
function showNotePopover(mark) {
  if (notePopover === null) {
    notePopover = document.createElement("div");
    notePopover.className = "note-popover";
    // Plain prose, announced as a note; focus stays on the mark, whose
    // aria-expanded says what happened.
    notePopover.setAttribute("role", "note");
    document.body.append(notePopover);
  }
  noteMarkShown?.setAttribute("aria-expanded", "false");
  notePopover.textContent = mark.getAttribute("data-note") ?? "";
  notePopover.hidden = false;
  noteMarkShown = mark;
  mark.setAttribute("aria-expanded", "true");

  // Placed after the text is in, because width decides height. Below the
  // mark, clamped to the window's edges; above it only when below would
  // run off the screen and above actually fits.
  const rect = mark.getBoundingClientRect();
  notePopover.style.left = "0px";
  notePopover.style.top = "0px";
  const box = notePopover.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const left = Math.max(8, Math.min(rect.left, width - box.width - 8));
  let top = rect.bottom + 6;
  if (top + box.height > window.innerHeight && rect.top - 6 - box.height > 0) {
    top = rect.top - 6 - box.height;
  }
  notePopover.style.left = `${left + window.scrollX}px`;
  notePopover.style.top = `${top + window.scrollY}px`;
}

/** @param {Element} mark */
function toggleNotePopover(mark) {
  if (noteMarkShown === mark) hideNotePopover();
  else showNotePopover(mark);
}

/**
 * The notes of the book on screen where it is one imported before the notes
 * were kept (D352), read back out of the book's own list of notes: `table`
 * is the note's text by the number of its mark, or null when the book gives
 * no certain answer (`notesByOrder`) - and while the reading is under way.
 * Kept for as long as the page stands, one book at a time: the answer is
 * the same every time the same book is asked, and asking costs a read of
 * every part of it.
 *
 * Nothing is written anywhere. The book's stored text stays as the import
 * left it; the note is put on the mark after each render, the way the mark
 * is named.
 *
 * @type {{ id: string, table: Map<number, string> | null } | null}
 */
let oldNotes = null;

/**
 * Reads the whole book for its marks and its notes, part by part, and puts
 * the notes on the marks on screen once the answer is in. Started by the
 * first render that names a bare mark, so a book with no such mark - every
 * book imported since, every book without footnotes - is never read for it.
 *
 * @param {{ id: string, parts: number }} book
 */
async function readOldNotes(book) {
  /** @type {NonNullable<typeof oldNotes>} */
  const mine = { id: book.id, table: null };
  oldNotes = mine;
  /** @type {{ marks: string[], notes: string[] }} */
  const found = { marks: [], notes: [] };
  let fits = true;
  try {
    for (let index = 0; fits && index < book.parts; index += 1) {
      const segment = await getBookSegment(book.id, index);
      // A part that cannot be read leaves the count unknown, and with it the
      // answer. So does a mark out of line - no later part can mend it.
      fits = segment !== null && readNoteParts(segment.blocks, found) && countFromOne(found.marks);
    }
  } catch (error) {
    console.warn("re/read: the book could not be read for its notes - its marks stay without them", error);
    fits = false;
  }
  if (!fits || oldNotes !== mine) return;
  mine.table = notesByOrder(found.marks, found.notes);
  if (mine.table !== null && shown !== null && shown.origin === "book" && shown.url === book.id) {
    applyNoteMarks(book);
  }
}

/**
 * The marks dressed for the hand and the keyboard, after every render: an
 * anchor without an href is not focusable on its own, and a screen reader
 * should hear what the little number does.
 *
 * And the marks that came without their notes, named (D349): a book
 * imported before the notes were resolved holds bare anchors with a digit
 * each, and nothing in the markup says which of them is a footnote's mark
 * and which a page number of the index. `isBareNoteMark` reads it off what
 * the anchor is glued to; the name it gets here (`data-note-mark`) is what
 * the stylesheet raises and what the highlighter steps off (`select.js`).
 *
 * Such a mark gets its note too where the book still holds it (D352,
 * `oldNotes`): the note of its number, unless the mark stands inside a note
 * itself. With a note it is a mark like any other - a role, a tab stop and
 * a press; without one nothing is promised, because there is nothing to open.
 *
 * The same name goes to the numbered references of an article from the web
 * (D353, `isReferenceLink`): the `[12]` that points at the list of sources
 * is a link still - it keeps its address and answers a press the way the
 * links setting says - and a mark in everything else. One name, so what
 * holds for a book's mark holds for it without being said again: the voice
 * does not read it (`read-aloud.js`), a highlight does not end on it
 * (`select.js`), the sentence shown with a phrase leaves it out
 * (`content/reading.js`), and the stylesheet raises the one its page raised
 * by a class.
 *
 * @param {{ id: string, parts: number } | null} book the book this text is
 *   a part of; null for everything that is not a book
 */
function applyNoteMarks(book) {
  if (contentElement === null) return;
  const table = book !== null && oldNotes !== null && oldNotes.id === book.id ? oldNotes.table : null;
  let bare = 0;
  for (const anchor of contentElement.querySelectorAll("a:not([href]):not([data-note])")) {
    if (!isBareNoteMark(anchor.textContent ?? "", textBefore(anchor))) continue;
    anchor.setAttribute("data-note-mark", "");
    bare += 1;
    if (table === null || standsInNote(anchor)) continue;
    const number = markNumber(anchor.textContent ?? "");
    const note = number === null ? undefined : table.get(number);
    if (note !== undefined) anchor.setAttribute("data-note", note);
  }
  // Asked of the links that point into a document alone: an article holds a
  // thousand links, and the look behind one is the dear part of the question.
  for (const anchor of contentElement.querySelectorAll('a[href*="#"]:not([data-note])')) {
    const link = {
      text: anchor.textContent ?? "",
      href: anchor.getAttribute("href") ?? "",
      raised: anchor.closest("sup") !== null || anchor.querySelector("sup") !== null,
      before: textBefore(anchor),
    };
    if (isReferenceLink(link)) anchor.setAttribute("data-note-mark", "");
  }
  for (const mark of contentElement.querySelectorAll("a[data-note]")) {
    // Once: a second pass (the notes of an old book arriving) must not close
    // the state of a mark whose note is open.
    if (mark.hasAttribute("aria-expanded")) continue;
    mark.setAttribute("tabindex", "0");
    mark.setAttribute("role", "button");
    mark.setAttribute("aria-expanded", "false");
    mark.setAttribute("aria-label", t("reader_footnote_aria", (mark.textContent ?? "").trim()));
  }
  // The first bare mark of a book not asked yet is what starts the reading.
  if (bare > 0 && book !== null && (oldNotes === null || oldNotes.id !== book.id)) void readOldNotes(book);
}

// A press anywhere else puts the note away - except on the mark itself,
// whose click is about to toggle it (closing here would reopen it there).
document.addEventListener("pointerdown", (event) => {
  if (noteMarkShown === null) return;
  const target = event.target;
  if (target instanceof Node && notePopover?.contains(target) === true) return;
  if (target instanceof Node && noteMarkShown.contains(target)) return;
  hideNotePopover();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && noteMarkShown !== null) hideNotePopover();
});

// The keyboard's press on a mark: role=button promises Enter and Space, and
// an anchor without an href delivers neither on its own.
contentElement?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const mark = event.target instanceof Element ? event.target.closest("a[data-note]") : null;
  if (mark === null) return;
  event.preventDefault();
  toggleNotePopover(mark);
});

// A link set to plain text must not answer a press (D95): the stylesheet took
// its dress, this takes its click - including the Enter of a focus restored by
// other means, which arrives here as a click too. `auxclick` besides, because
// a middle click opens a tab without ever firing `click`. The mode is read at
// press time, so the switch in the panel needs no rewiring here.
/** @param {MouseEvent} event */
function onArticleLink(event) {
  // A footnote mark answers in place, whatever the links mode says - it is
  // not a link any more, and nothing about it navigates.
  const mark = event.target instanceof Element ? event.target.closest("a[data-note]") : null;
  if (mark !== null) {
    event.preventDefault();
    if (event.type === "click" && event.button === 0) toggleNotePopover(mark);
    return;
  }
  if (settings.reader.links !== "plain") return;
  const pressed = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (pressed !== null) event.preventDefault();
}

contentElement?.addEventListener("click", onArticleLink);
contentElement?.addEventListener("auxclick", onArticleLink);
contentElement?.addEventListener("click", onPicturePress);
contentElement?.addEventListener("keydown", onPicturePress);
contentElement?.addEventListener("click", onCaptionPress);

// The same reading side as on any other page, on whichever ground the view
// stands: the article in the document views, the quote rows on the
// highlights page (D109) - the quotes are the reader's own kept passages,
// and rereading them with the underlines and the bubble is exactly what
// this extension is for. The reader's own heading, the lists' furniture and
// the links in the menu are not text anybody is learning from, and nothing
// under either ground changes unless the code above changes it, so there is
// nothing for an observer to watch. Every pointer selects through our own
// gesture here (D80/D81, the mouse since D86) - this is our page, so
// refusing the native selection is allowed, and it is the one way to select
// whole words with no system menu in the way and the bubble landing exactly
// on the finger or the button lifting. For the same reason the bubble pins
// to the page rather than the viewport (`anchored`): it rides the scroll
// with its phrase like a margin note, which only a layout we control can
// promise to survive. `plainLinks` tells the gesture when links are dressed
// as plain text (D95): then a hold or a press on one selects its word like
// any other - without this, a word in a link could be neither followed nor
// selected. A quote holds no links, so over the rows the flag simply never
// answers.

/** The element the learning side stands on right now - null until a view roots it. */
/** @type {Element | null} */
let readingGround = null;

/**
 * Points the learning side at one element's text (D109). Re-rooting is a
 * full stop-and-start, because the gesture takes its ground once at start;
 * the same ground asks for nothing - `rescan` already serves new text under
 * old ground, and the vocabulary held by the running side is not re-read
 * for no reason. One config for every ground: the highlighter's hooks
 * consult the pen (D106), and only the document views ever put it in the
 * hand - over the quote rows `marking()` is always false, so the marker
 * grammar never wakes there.
 *
 * @param {Element | null} ground
 */
function rootReadingSide(ground) {
  if (ground === null || ground === readingGround) return;
  readingGround = ground;
  stopReadingSide();
  start({
    root: ground,
    observe: false,
    ownSelection: true,
    anchored: true,
    // How far down the window our own chrome is stuck over the text (D138):
    // the bubble's placement and its scroll assist stop where the bar
    // begins, and the assist's kept line parks under the bar, not beneath
    // it. The same measure the reading position, the voice and the page
    // keys already live by (D93, D127); over the highlights page the chrome
    // scrolls away like any heading, and the measure honestly says so.
    covered: textFold,
    // The bubble's own door to the settings - an error's one button - walks
    // the same road as the bar's mark (D139): this tab, so the way back
    // exists. Everywhere else the bubble keeps asking the background.
    openSettings: (section) => goToSettings(section),
    // The bubble that found no model (D326): which pair this text calls
    // for, and the press that fetches it here - model, then dictionary -
    // instead of a walk to the settings' lists.
    pairOffer,
    installPair,
    watchPair,
    cancelPair,
    onBubbleClosed: awaitInstallCalm,
    plainLinks: () => settings.reader.links === "plain",
    // The bubble dresses for the paper it stands on: the reader's theme by
    // name, asked live because the Aa panel can change it mid-session.
    // `auto` names nothing - the browser answers there, and so does the
    // bubble's own media query.
    scheme: () => (settings.reader.theme === "auto" ? null : settings.reader.theme),
    // How many saved phrases the paint found in the text (D226), for the
    // header line - only over a document: the highlights page roots the
    // side over its quote rows, and their count is nobody's text.
    onPainted: (found) => {
      if (readingGround !== article) return;
      foundPhrases = found;
      renderFacts();
    },
    // A press that found nothing to put away (D233): read by pages, the
    // page turns on it - the outer thirds of the window, the way every
    // e-reader turns - and nothing happens on it otherwise, as before.
    onBareTap,
    // The highlighter's hooks (D106): whether the pen is in the hand, where
    // marks may anchor (the rebuilt content - the reader's own title has no
    // block order to write against), what a finished stroke becomes, and what
    // a tap means while the pen is up. The delete bubble is ours the way the
    // translation bubble is - presses on it must not read as the page's. So
    // are the pictures line under the header (D231), the site line over
    // it (D232) and the reader's note under them (D284): a hold on the
    // press is a press held, a hold on the arrow is the browser's own
    // gesture on a link, and the site's name and the reader's own words
    // are no words to look up - none of them a word to select.
    alsoOwns: (target) =>
      target instanceof Node &&
      (markBar?.contains(target) === true ||
        picturesOffer?.contains(target) === true ||
        sourceLine?.contains(target) === true ||
        docTagsLine?.contains(target) === true ||
        docNoteLine?.contains(target) === true),
    marking: () => markerOn,
    markRoot: () => contentRoot(),
    onMarked: (range) => void onMarked(range),
    // A stroke taking its first word: whatever mark was active is about to be
    // stale - its pins would stand over yesterday's outline while the new one
    // is drawn (Michał's report).
    onMarkStart: () => deselectMark(),
    onMarkTap,
    // The active mark's pins as handles (D181): where a press finds one,
    // what the drag taking lifts, and what its end rewrites.
    markHandleAt,
    onMarkResizeStart,
    onMarkStretch,
    onMarkResized: (range) => void onMarkResized(range),
    // The page turned under a range stretched to the window's edge
    // (D239): where the pointer stands, when the stretch is over, and
    // where the stretch is read at the edge - the page's own edge.
    onStretch,
    onStretchEnd: disarmEdge,
    stretchPoint,
    // The no-translation trim's two hands (D121): the dictionaries and the
    // voice of the document on screen. The dictionaries by the one rule every
    // page asks in (D191, `languagesToAsk`): the pair's source first, the
    // document's own declaration second, for the word the pair's dictionaries
    // did not know. The voice by the rule the voice panel already lives by
    // (`speechLang`) - the document's own declaration first, the pair's
    // source as the stand-in - because reading the whole document aloud has
    // to go in one voice, and the bubble's is the same one. Only over a
    // document: the quote rows of the highlights page show many documents at
    // once, and a lookup in a guessed language would find real entries for
    // words nobody asked about.
    quietLookup: (text) =>
      shown === null
        ? Promise.resolve(null)
        : lookUpAnswer(text, { pair: settings.sourceLang, declared: primaryLanguage(article?.getAttribute("lang") ?? "") }),
    quietVoice: () =>
      shown === null
        ? null
        : { lang: speechLang(), voiceURI: settings.ttsVoices[primaryLanguage(speechLang())] },
  });
}

// A reload standing on a shown picture's entry (D318) has no picture to show
// for it: the entry is turned back into the document's it was written over,
// before the line below reads it - so the reload opens that document, and the
// step back from it is the document's own.
const pictureStanding = asPictureState(history.state);
if (pictureStanding !== null) history.replaceState(underPicture(pictureStanding), "");

// A reload standing on a room's entry (D243) opens that room again: the entry
// says a room stood here, and a reload that swallowed the visit would be a
// step nobody took. What lay under it is asked for when the room is left
// (D398), because only then is the entry beneath there to be read. Asked at
// once, over the room's entry, the highlights and the sync wrote a second
// entry over it - the arrow then had to be pressed twice - and a document
// came back as the reading list.
const roomStanding = asRoomState(history.state);
if (roomStanding !== null) {
  openRoom(roomStanding.kind, roomStanding.section, true);
  roomLeavingTo = "load";
  // Unless the tab was asleep and a press made in another one has woken it
  // (D401): that press leaves the room, as it does in a tab that is awake.
  sourceAt = pressSeen(history.state);
  void readReaderPress().then((press) => {
    if (press.at !== 0 && press.at !== sourceAt) void showPage();
  });
} else {
  // The load-time ask is the one that may be a reload standing on a document's
  // history entry - the only caller allowed to reopen from it (D102).
  void showPage(true);
}
