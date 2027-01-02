/**
 * Files out of the app. The extension saves one by pressing a link of its own
 * making (`<a download>` over a `blob:`), which a WebView does nothing with;
 * here the same press opens the system's Share sheet, with Save among its
 * answers.
 *
 * @param {{ save: (name: string, bytes: Uint8Array) => Promise<void>, own: typeof fetch }} given
 */
export function catchDownloads({ save, own }) {
  const press = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function click() {
    if (!this.hasAttribute("download") || !this.href.startsWith("blob:")) return press.call(this);
    const name = this.download;
    // Asked for now and not later: the caller takes the address back right after the press.
    void own(this.href)
      .then((file) => file.arrayBuffer())
      .then((bytes) => save(name, new Uint8Array(bytes)))
      .catch((error) => console.error("re/read: the file was not saved", error));
  };
}
