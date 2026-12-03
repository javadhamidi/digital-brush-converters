// What the page says about each converter: the drop zone's wording, the options it offers, the
// route's status, and its steps (a one-line summary for the Process list, and the full
// explanation shown when a step is opened). Keyed by route id, "<from>-to-<to>" as in lib/nav.js.
// The `info` strings are trusted HTML written here, never built from file contents.

const KRITA_PRESETS = 'A <code>.kpp</code> preset is a <strong>PNG thumbnail</strong> with the preset XML in a text chunk. The thumbnails under Output are sample strokes drawn with the converted settings.';
const KRITA_BUNDLE = 'A Krita <code>.bundle</code> is a zip. It holds an uncompressed <code>mimetype</code>, a manifest with an <strong>MD5 for every file</strong>, the presets, the tips (<code>brushes/</code>) and the textures (<code>patterns/</code>). The presets are tagged with the bundle name.';
const KRITA_READ = 'A Krita <code>.bundle</code> is a ZIP of presets, tips and patterns. Each <code>.kpp</code> preset is a <strong>PNG</strong> whose <code>preset</code> text chunk (often <strong>zlib-compressed</strong>) holds the settings as XML. Filter, clone and other engines that edit pixels instead of painting are skipped.';
const SUT_WRITE = (what) => `A CSP <code>.sut</code> is a <strong>SQLite 3 database</strong> with three tables. <code>Node</code> holds the name, <code>Variant</code> holds the settings as typed columns, and <code>MaterialFile</code> holds the tip as a <strong>tar archive</strong> containing <code>thumbnail/thumbnail.png</code>. It's built with <strong>sql.js</strong> (SQLite compiled to WebAssembly). Several ${what} are downloaded together as a <code>.zip</code>.`;

const NOT_IN_PROCREATE = (what) => `<strong>Not yet tried in Procreate.</strong> The ${what} are built to Procreate's format, but they haven't been imported into the app yet. Expect to tweak the results, and keep your original brushes.`;
const EXPERIMENTAL_CSP = '<strong>Experimental.</strong> Clip Studio keeps tips in an encrypted layer format that can be read but not written, so the tip goes in as a plain image. These files aren\'t yet confirmed to import in Clip Studio Paint.';

/** The drop zone's file-type pills per source app. */
export const PILLS = {
  csp: ['.sut', '.zip pack', 'folder'],
  procreate: ['.brush', '.brushset', '.zip pack'],
  krita: ['.bundle', '.kpp', '.zip', 'tips'],
  photoshop: ['.abr', '.zip pack'],
};

/** Route status: the badge over the panel, and the short note in the drop zone. */
export const STATUS = {
  tested: { badge: 'Tested in Krita 5.3 & 6.0' },
  untested: { badge: 'Not yet tried in Procreate', note: 'Not yet tried in Procreate. Keep your original brushes.' },
  experimental: { badge: 'Experimental', note: 'The tip is saved as a plain image. Clip Studio Paint may reject the file.' },
};

const bundleOptions = (placeholder) => ({ title: 'Bundle options', name: 'Bundle name', placeholder, author: true, tip: true });
const setOptions = (placeholder) => ({ title: 'Brush set options', name: 'Brush set name', placeholder });

export const COPY = {
  'csp-to-krita': {
    status: 'tested',
    intro: 'Turn Clip Studio Paint sub tools into a Krita resource bundle you can import in one go. Tips and paper textures come across at full resolution, along with pressure curves, spacing, rotation, scatter and dual brushes.',
    dropHint: 'Everything goes into one Krita bundle.',
    hint: 'Drop CSP sub tool files (.sut), a folder of them, or a .zip brush pack.',
    options: bundleOptions('CSP Brushes'),
    steps: [
      { name: 'Read brushes', sum: 'Opens each .sut file and reads its settings.',
        info: 'A <code>.sut</code> is a <strong>SQLite database</strong>. <code>Node</code> holds the brush name, <code>Variant</code> holds one column per setting, and <code>MaterialFile</code> holds the images. Image settings such as <code>BrushPatternImageArray</code> are lists of references to materials by path.' },
      { name: 'Decode images', sum: 'Extracts the tip and paper texture images.', mats: true,
        info: 'Each material is a <strong>tar archive</strong> whose <code>.layer</code> file is a "C2F" container around another SQLite database. Its first 5&nbsp;KiB are encrypted, so we walk the plaintext <strong>4096-byte pages</strong> directly. We then inflate the layer\'s <strong>256&times;256 zlib tiles</strong> (8-bit gray, 1-bit or BGRA). Tip shape comes from <strong>transparency</strong>, just as in CSP.' },
      { name: 'Map settings', sum: 'Translates the settings for Krita\'s Pixel brush.',
        info: `Settings map onto Krita's <strong>Pixel brush</strong>:
        <ul>
          <li>Size, opacity and density map directly.</li>
          <li>Spacing uses the fixed or narrow / normal / wide setting.</li>
          <li>Effector curves become Pressure / Speed / Fuzzy sensors.</li>
          <li>Rotation follows the stroke or is random.</li>
          <li>Thickness maps to Ratio and spray to Scatter.</li>
          <li>The paper texture becomes Krita's Texture option, and the dual brush becomes Krita's masking brush. Krita textures each dab while CSP textures the whole stroke, so the texture's mode, brightness and contrast are worked out per brush from the tip, spacing and flow, to leave about as much paint, tone by tone, as CSP does.</li>
        </ul>
        Watercolor, taper and color jitter have no Krita equivalent and are listed per brush.` },
      { name: 'Write presets', sum: 'Writes a .kpp preset per brush, with a sample stroke.', info: KRITA_PRESETS },
      { name: 'Bundle', sum: 'Packs the presets, tips and textures into one .bundle.', info: KRITA_BUNDLE },
    ],
  },

  'csp-to-procreate': {
    status: 'untested',
    intro: 'Turn Clip Studio Paint sub tools into Procreate brushes. One sub tool becomes a <code>.brush</code>; several, a folder or a <code>.zip</code> pack become one <code>.brushset</code>. You get the full-resolution tip and grain, plus size and opacity pressure with their minimums, spacing and orientation.',
    caution: NOT_IN_PROCREATE('files'),
    dropHint: 'One brush gives a .brush, several give a .brushset.',
    hint: 'Drop Clip Studio Paint sub tool files (.sut), a folder of them, or a .zip brush pack.',
    options: setOptions('CSP Brushes'),
    steps: [
      { name: 'Read brushes', sum: 'Opens each .sut file and reads its settings.',
        info: 'A <code>.sut</code> is a <strong>SQLite 3 database</strong>. <code>Node</code> holds the brush name and links to its settings. <code>Variant</code> holds every parameter as a typed column, with dynamics stored as binary "effector" blobs. <code>MaterialFile</code> holds the images. We open it with <strong>sql.js</strong>, which is SQLite compiled to WebAssembly. A <code>.zip</code> pack is opened first and its <code>.sut</code> files are picked out.' },
      { name: 'Decode images', sum: 'Turns the tip and paper texture into Shape and Grain images.', mats: true,
        info: 'Each <code>MaterialFile</code> BLOB is a <strong>tar archive</strong>. Inside it, a <code>.layer</code> file wraps an encrypted-header SQLite database, and we decode its <strong>zlib pixel tiles</strong> at full resolution. CSP takes the tip shape from <strong>transparency</strong>. Procreate wants <strong>white = paint on black</strong>, so we draw the shape that way. Paper textures are flattened and inverted into <code>Grain.png</code>.' },
      { name: 'Map settings', sum: 'Translates the settings for Procreate.', table: ['CSP Column', 'Value', 'Procreate Key', 'Fidelity'],
        info: 'Maps CSP <code>Variant</code> columns onto Procreate\'s <strong>SilicaBrush</strong> keys, the same names Procreate itself writes. Pressure settings come from the decoded effectors: size and opacity pressure with their <strong>minimums</strong>. Spacing uses CSP\'s fixed / narrow / normal / wide setting, and rotation follows the stroke or is random. The table shows the mapping for the first brush.' },
      { name: 'Write brushes', sum: 'Writes each brush\'s Brush.archive settings file.',
        info: 'We write a <code>bplist00</code> file from scratch. This means building the full <strong>NSKeyedArchive</strong> object graph (<code>$archiver</code>, <code>$version</code>, <code>$top</code>, <code>$objects</code>) and serialising every object with its <strong>type nibble</strong>. Numbers are big-endian, followed by an offset table and a 32-byte trailer. The root <code>SilicaBrush</code> object sits at <code>$objects[1]</code>. The log shows the details for the first brush.' },
      { name: 'Package', sum: 'Packs one brush into a .brush, several into a .brushset.',
        info: `A single brush becomes a <code>.brush</code> ZIP holding four files:
        <ul>
          <li><code>Brush.archive</code>: the binary plist.</li>
          <li><code>Shape.png</code>: the tip.</li>
          <li><code>Grain.png</code>: the texture, if the brush has one.</li>
          <li><code>QuickLook/Thumbnail.png</code>: a sample stroke.</li>
        </ul>
        Several become a <code>.brushset</code>: one folder per brush, named by its ID, and a <code>brushset.plist</code> listing them. Open either on your iPad (AirDrop or the Files app) to import it.` },
    ],
  },

  'procreate-to-krita': {
    status: 'tested',
    intro: 'Turn Procreate brushes and brush sets into one Krita resource bundle. The Shape and Grain images come across at full resolution, along with size and opacity pressure, speed, jitter, rotation, roundness, colour jitter, tilt and start taper.',
    dropHint: 'Everything goes into one Krita bundle.',
    hint: 'Drop Procreate .brush or .brushset files, or a .zip of them.',
    options: bundleOptions('Procreate Brushes'),
    steps: [
      { name: 'Read brushes', sum: 'Opens each brush and reads its roughly 200 settings.',
        info: 'A <code>.brush</code> is a <strong>ZIP</strong>. Its <code>Brush.archive</code> is an Apple <strong>binary plist</strong> written by NSKeyedArchiver: a flat <code>$objects</code> table whose <code>SilicaBrush</code> entry holds about 200 settings. A <code>.brushset</code> is a ZIP of brush folders listed in <code>brushset.plist</code>. The <code>Reset/</code> copy some brushes carry is skipped.' },
      { name: 'Decode images', sum: 'Turns the white Shape and Grain images into alpha masks.', mats: true,
        info: 'Procreate paints with <strong>white</strong>: <code>Shape.png</code> is the tip and <code>Grain.png</code> the texture. Krita tips paint with <strong>dark ink and transparency</strong>, so the shape is turned into an alpha mask. Brushes that use one of Procreate\'s <strong>built-in</strong> shapes or grains store only its name, and the image itself is Procreate\'s. The name picks a <strong>stand-in</strong>: Krita\'s own round tip for the hard, soft and oval shapes, or a tip or grain generated from noise to match its kind (sponge, charcoal, bristles, paper, bark…). Brushes under 20 px get no stand-in grain: on a thin line it breaks the stroke up.' },
      { name: 'Map settings', sum: 'Translates the settings for Krita\'s Pixel brush.',
        info: `Settings map onto Krita's <strong>Pixel brush</strong>:
        <ul>
          <li>Pressure and speed amounts become Pressure / Speed sensor curves.</li>
          <li>Spacing maps directly, and jitter becomes Scatter.</li>
          <li>Rotation follows the stroke or the pen's tilt direction (azimuth), with random rotation added on top. Roundness becomes Ratio.</li>
          <li>Colour jitter becomes Krita's Hue / Saturation / Value options, per dab or per stroke.</li>
          <li>Tilt fading becomes a Tilt elevation curve on opacity, and a start taper a Distance curve on size and opacity.</li>
          <li>The grain becomes Krita's Texture option. Krita textures each dab while Procreate grains the whole stroke, so its mode, brightness and contrast are worked out per brush from the tip, spacing and flow, to leave about as much paint, tone by tone, as Procreate does.</li>
        </ul>
        Brush sizes and taper lengths are estimates, since Procreate doesn't document their units. Wet mixing, wet edges, end tapers and tilt-to-size have no Krita equivalent and are listed per brush.` },
      { name: 'Write presets', sum: 'Writes a .kpp preset per brush, with a sample stroke.', info: KRITA_PRESETS },
      { name: 'Bundle', sum: 'Packs the presets, tips and textures into one .bundle.', info: KRITA_BUNDLE },
    ],
  },

  'procreate-to-csp': {
    status: 'experimental',
    intro: 'Turn Procreate brushes into Clip Studio Paint sub tools, one <code>.sut</code> per brush. It carries over the Shape image, size, opacity, spacing, pressure, rotation and grain settings.',
    caution: EXPERIMENTAL_CSP,
    dropHint: 'A brush set gives one .sut per brush.',
    hint: 'Drop Procreate .brush or .brushset files, or a .zip of them.',
    options: null,
    steps: [
      { name: 'Read brushes', sum: 'Opens each brush and reads its settings.',
        info: 'A <code>.brush</code> is a <strong>ZIP</strong>. Its <code>Brush.archive</code> is an Apple <strong>binary plist</strong> (magic <code>bplist00</code>). A 32-byte trailer locates the offset table, and every object starts with a <strong>type nibble</strong>. The plist is an <strong>NSKeyedArchive</strong>: <code>$top.root</code> points by UID into a flat <code>$objects</code> table, and resolving those UIDs gives the <code>SilicaBrush</code> settings. A <code>.brushset</code> holds one folder per brush. The <code>Reset/</code> copy some brushes carry is skipped.' },
      { name: 'Decode images', sum: 'Inverts the white Shape image into a dark-ink tip.', mats: true,
        info: 'Procreate paints with <strong>white</strong>, and CSP with <strong>dark ink</strong>, so the shape is inverted. Brushes that use one of Procreate\'s <strong>built-in</strong> shapes only store its name, so common ones (hard, soft, oval) are approximated.' },
      { name: 'Map settings', sum: 'Translates the settings for Clip Studio Paint.', table: ['Procreate Key', 'Value', 'CSP Column', 'Fidelity'],
        info: 'Procreate keys map onto CSP <code>Variant</code> columns. The mapping is <strong class="c-ok">direct</strong> where the two apps mean the same thing and <strong class="warn">approximate</strong> where they don\'t quite. Brush sizes are estimates, since Procreate doesn\'t document its size unit. The table shows the first brush.' },
      { name: 'Write .sut', sum: 'Writes a .sut per brush, with the tip as a plain image.', info: SUT_WRITE('brushes') },
    ],
  },

  'krita-to-procreate': {
    status: 'untested',
    intro: 'Turn a Krita bundle or presets into a Procreate brush set. Tips come across whether Krita generates them or loads them from an image, along with textures, pressure and speed curves, rotation, scatter and roundness.',
    caution: NOT_IN_PROCREATE('brush sets'),
    dropHint: 'Loose .kpp presets can come with their tip and pattern files.',
    hint: 'Drop a Krita .bundle, .kpp presets (with their tip files), or a .zip of them.',
    options: setOptions('from the bundle'),
    steps: [
      { name: 'Read brushes', sum: 'Opens the bundle or presets and reads their settings.', info: KRITA_READ },
      { name: 'Decode images', sum: 'Draws or loads each tip, then makes Shape and Grain images.', mats: true,
        info: 'Krita\'s <strong>generated</strong> tips (round, square, soft, gaussian) are drawn from their settings. <strong>Image</strong> tips are PNG or SVG files, and <strong>animated</strong> tips are GIMP <code>.gih</code> image hoses holding several images. Procreate paints with white, so every tip becomes a <strong>white-on-black</strong> <code>Shape.png</code>, and the texture becomes <code>Grain.png</code>.' },
      { name: 'Map settings', sum: 'Turns Krita\'s sensor curves into Procreate settings.',
        info: 'Krita drives each option with <strong>sensor curves</strong>. A pressure curve becomes Procreate\'s pressure <strong>amount</strong>, taken from where the curve starts, and a speed curve becomes speed size. A drawing-angle sensor on rotation becomes "follow stroke", and a random sensor becomes rotation scatter. Ratio becomes roundness and Scatter becomes jitter. Sizes are estimates, since Procreate doesn\'t document its size unit.' },
      { name: 'Write brushes', sum: 'Writes each brush\'s Brush.archive settings file.',
        info: 'Each brush gets a <code>Brush.archive</code>, an NSKeyedArchiver <strong>binary plist</strong> with a <code>SilicaBrush</code> object, written using the same key names Procreate uses. The thumbnails under Output are sample strokes drawn with the converted settings.' },
      { name: 'Package', sum: 'Packs one brush into a .brush, several into a .brushset.',
        info: 'A single brush becomes a <code>.brush</code> ZIP. Several become a <code>.brushset</code>: one folder per brush, named by its ID, and a <code>brushset.plist</code> listing them. Open either on your iPad (AirDrop or the Files app) to import it.' },
    ],
  },

  'krita-to-csp': {
    status: 'experimental',
    intro: 'Turn Krita presets into Clip Studio Paint sub tools, one <code>.sut</code> per preset. It carries over the tip, size, opacity, spacing, pressure, rotation and scatter.',
    caution: EXPERIMENTAL_CSP,
    dropHint: 'Loose .kpp presets can come with their tip and pattern files.',
    hint: 'Drop a Krita .bundle, .kpp presets (with their tip files), or a .zip of them.',
    options: null,
    steps: [
      { name: 'Read brushes', sum: 'Opens the bundle or presets and reads their settings.', info: KRITA_READ },
      { name: 'Decode images', sum: 'Draws or loads each tip, stored dark on white.', mats: true,
        info: 'Generated tips are drawn from their settings. Image tips are read from PNG, SVG and GIMP <code>.gbr</code> / <code>.gih</code> files. CSP draws with <strong>dark ink</strong>, so each tip is stored <strong>dark on white</strong>.' },
      { name: 'Map settings', sum: 'Turns Krita\'s sensor curves into CSP settings.',
        info: 'Krita\'s <strong>sensor curves</strong> are reduced to pressure and speed amounts, rotation (follow stroke or random), roundness, scatter and texture strength. These go through the same mapping as the Procreate → CSP converter.' },
      { name: 'Write .sut', sum: 'Writes a .sut per preset, with the tip as a plain image.', info: SUT_WRITE('presets') },
    ],
  },

  'photoshop-to-krita': {
    status: 'tested',
    intro: 'Turn Photoshop brushes into one Krita resource bundle. Each preset keeps its name, tip and texture, along with size, angle and roundness dynamics, scattering, the dual brush, transfer and colour jitter.',
    note: 'Krita can open <code>.abr</code> files itself, but it only keeps the tip images.',
    dropHint: 'Everything goes into one Krita bundle.',
    hint: 'Drop Photoshop .abr brush files, or a .zip of them.',
    options: bundleOptions('Photoshop Brushes'),
    steps: [
      { name: 'Read brushes', sum: 'Opens each .abr and reads its tips, patterns and presets.',
        info: `An <code>.abr</code> from Photoshop 7 or later is a series of tagged <strong>sections</strong>:
        <ul>
          <li><code>samp</code> holds the tip images and <code>patt</code> the patterns.</li>
          <li><code>desc</code> holds every preset's settings as an <strong>action descriptor</strong>, Photoshop's own typed key-value format.</li>
          <li>Newer files add <code>phry</code>, the folders of the Brushes panel.</li>
        </ul>
        Files from Photoshop 6 and earlier are a plain list of tips, each with a size and spacing.` },
      { name: 'Decode images', sum: 'Unpacks the tip and pattern images.', mats: true,
        info: 'A tip image is an 8- or 16-bit grayscale <strong>coverage mask</strong>, usually compressed row by row with PackBits run-length encoding. 255 means full paint, so it becomes a Krita alpha mask as it is. Patterns are stored the same way, one colour channel at a time.' },
      { name: 'Map settings', sum: 'Translates the settings for Krita\'s Pixel brush.',
        info: `Settings map onto Krita's <strong>Pixel brush</strong>:
        <ul>
          <li>Each Photoshop control (pen pressure, fade, tilt, direction…) becomes a Krita sensor, and jitter becomes a Random sensor.</li>
          <li>Scattering becomes Scatter. Count is imitated with tighter spacing.</li>
          <li>The texture keeps its mode, since Krita 5 has Photoshop's height and burn modes. The dual brush becomes Krita's masking brush.</li>
          <li>Transfer becomes Opacity and Flow sensors. Colour jitter becomes the Mix and H/S/V options.</li>
        </ul>
        Bristle and erodible tips, wet edges and noise have no Krita equivalent and are listed per brush.` },
      { name: 'Write presets', sum: 'Writes a .kpp preset per brush, with a sample stroke.', info: KRITA_PRESETS },
      { name: 'Bundle', sum: 'Packs the presets, tips and textures into one .bundle.',
        info: KRITA_BUNDLE.replace('the bundle name.', 'the bundle name, and with their Photoshop folder when they\'re in one.') },
    ],
  },
};
