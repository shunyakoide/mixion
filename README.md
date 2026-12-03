<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Mixion</h1>

<p align="center">
  Mixed media animation. You draw, Mixion does the rest.
</p>

<p align="center">
  <a href="https://mixion.shunyakoide.com/"><strong>Open the app</strong></a> ·
  <a href="README.ja.md">日本語</a>
</p>

<table align="center">
  <tr>
    <td align="center"><img src="docs/images/drawn-page.jpg" width="380" alt="A printed A4 page with 12 frames of rippling water, the word mixion hand-lettered on each"></td>
    <td align="center"><img src="docs/images/demo.gif" width="460" alt="The scanned pages played back: the lettering wobbles over the moving water"></td>
  </tr>
  <tr>
    <td align="center">A printed page after drawing</td>
    <td align="center">The animation made from the scans</td>
  </tr>
</table>

Mixed media animation is drawing or collaging over the frames of a video, one by one, on paper. The drawing is the fun part. Splitting the video into frames, laying them out for printing, cutting the scans up again and putting them back in order is not. Mixion does that part.

It runs entirely in your browser. There is no server, no account and nothing to install, and nothing you load is uploaded anywhere. Every printed page carries a QR code with the project settings, so you can close the tab, come back next week with your scans, and carry on from the Scan step on any machine: *Import scanned pages* on the first screen starts there without the video.

## How it works

**1. Print.** Choose or drop a video on the first screen, pick the frame rate and how many frames go on each page, and save the PDF. The motion preview plays the frames at the chosen rate, so you can see how choppy it will look before printing. Vertical videos get portrait pages.

<img src="docs/images/print.webp" width="800" alt="The Print step with the sample clip: frame rate and grid options, the motion preview, and the first two of the four print pages">

**2. Draw.** Print on A4 and draw, paint or paste on the frames. Keep the four corner markers and the QR code clean, and do not cut the pages apart.

**3. Scan.** Scan each page (300 dpi is plenty) and import the files. Mixion reads the page number and settings from the QR code, finds the corner markers, straightens the page and cuts out every frame. Crooked or sideways scans are fine, and so is a phone photo. If a corner was not found, click it, or press Enter on it and move it with the arrow keys. If no QR code can be read, Mixion asks for the settings instead (before importing, open *QR unreadable? Enter the settings by hand*).

<img src="docs/images/scan.webp" width="800" alt="The Scan step: two imported pages, all 24 frames cut, with the detected corners and the frame boxes drawn over the scan">

**4. Animate.** Play the result and save it as MP4 or GIF. Drop the original video to bring back its audio and to fill in any frames you did not scan.

<img src="docs/images/animate.webp" width="800" alt="The Animate step: the player, the strip of cut frames, the original video for its audio, and the MP4 and GIF options">

## Try it without a printer

- **Draw digitally.** On the Print step, *Drawing digitally? Save the pages as PNG instead* downloads a zip with one 300 dpi image per page instead of the PDF. Open them in Procreate, Clip Studio or Photoshop, draw on a layer above, export each page as a flattened PNG or JPEG at the same size, and import those in Scan. The markers and the QR code are read from the image just as from a scan.
- **Try the sample** on the first screen imports two bundled pages that were printed from a 3-second clip of water, drawn on and scanned, and stops at Scan so you can see how the frames were cut before going on to Animate.
- **Check the flow before printing: import the printed pages as they are**, a small link on the Scan step, renders the print pages of your own video and imports them as if they were scans. Use it to settle on the frame rate and grid before printing.
- Open the app with `?sample` to start on the Print step with a bundled 5-second colour-bar clip loaded.

## Requirements

- A browser with WebCodecs: Chrome or Edge 94 or later, Safari 16.4 or later, or Firefox 130 or later. On iPhone, Safari runs the Scan and Animate steps and saves GIFs; MP4 export there has not been tested yet. Older browsers get a message instead of the app. The save dialog for PDF, MP4 and GIF exists only in Chrome and Edge; other browsers put the file in Downloads.
- A printer for A4 paper and a scanner, or a phone camera.

The interface is in English and Japanese, and works from the keyboard: the option chips are picked with the arrow keys. The app stores only the chosen language and the export settings (size, quality, GIF width) in the browser.

## Development

Requires Node 24 (see `.node-version`).

```bash
npm install
npm run dev
```

`npm test` runs the unit tests, `npm run lint` runs oxlint, and `npm run build` type-checks and builds. How the code is organised, the dev-only hooks for faking scans, and how the site is deployed are described in [CONTRIBUTING.md](CONTRIBUTING.md). Issues and pull requests are welcome, in English or Japanese. Please follow the [code of conduct](CODE_OF_CONDUCT.md), and report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Code copied from other projects is listed with its notices in [public/third-party-notices.md](public/third-party-notices.md); the licenses of the bundled npm packages are written to `third-party-licenses.md` at build time and served next to the app.
