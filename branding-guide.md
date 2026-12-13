# HospitalityHub — Brand Identity & Design System

**Every Guest. Every Stay. Connected.**

The direction should feel like a **premium, professional hospitality brand**: calm, welcoming, trustworthy, and operationally efficient. The visual identity should communicate that HospitalityHub understands hotel operations and guest relationships, not just software.

Personality: Premium · Welcoming · Trustworthy · Operationally focused

Apply this system consistently to the dashboard, guest directory, guest profiles, reporting, settings and the mobile PWA. Do not introduce different visual styles on individual pages.

Implementation: tokens live at the top of [`docs/styles.css`](docs/styles.css).

---

## 1. Brand color palette

### Primary brand palette

| Color | Hex | Role | Use for |
| --- | --- | --- | --- |
| **Steel Blue** | `#718A96` | Primary | Sidebar / primary navigation, primary CTA buttons, key interactive elements |
| **Midnight Navy** | `#17283F` | Secondary | Headings, body emphasis, icons, secondary buttons, strong contrast |
| **Mist** | `#DCE3E7` | Background | Main application background, page canvas, subtle section separation |
| **Pale Gold** | `#E9D9AE` | Accent | Active navigation indicators, highlights, selected states, subtle emphasis |
| **Cloud White** | `#F4F5F3` | Surface | Dashboard cards, tables, content containers, standard panels |
| **Pure White** | `#FFFFFF` | Elevated | Forms, dialogs, dropdowns, elevated panels and input fields |

### Recommended color hierarchy

| UI element | Color | Hex |
| --- | --- | --- |
| Main sidebar / navigation | Steel Blue | `#718A96` |
| Primary CTA | Steel Blue | `#718A96` |
| Main page background | Mist | `#DCE3E7` |
| Cards and tables | Cloud White | `#F4F5F3` |
| Forms and dialogs | Pure White | `#FFFFFF` |
| Main headings | Midnight Navy | `#17283F` |
| Body text | Midnight Navy | `#17283F` |
| Active navigation | Pale Gold | `#E9D9AE` |
| Secondary buttons | Midnight Navy | `#17283F` |

**Important:** Pale Gold is an accent, never a large background color. Steel Blue stays the recognizable brand color throughout the application.

### Functional colors

Supporting UI colors, not additions to the core brand identity. Use them for statuses, alerts and operational indicators, and keep them restrained.

| Purpose | Color | Hex |
| --- | --- | --- |
| Success / returning guest | Muted Green | `#527A65` |
| Warning / attention | Warm Amber | `#B7833D` |
| Error / critical | Muted Red | `#B65F5F` |
| Neutral / inactive | Slate Grey | `#84919A` |
| Borders / dividers | Light Grey | `#D3DCE0` |

### Accessibility addendum (WCAG 2.1 AA)

Several brand colors do not reach the 4.5:1 contrast needed for normal-size text. Brand colors are used as-is for **fills, borders, icons and large elements**. Wherever **small text** sits on or in one of them, a deeper shade of the same hue is used instead.

| Brand color | Problem | Text-safe shade | Where used |
| --- | --- | --- | --- |
| Steel Blue `#718A96` | White text on it is 3.6:1 | **Steel Blue 600 `#5D717B`** (white text 5.1:1); hover / text links **`#4D5F68`** | Header, nav bar, primary buttons, step numbers; links |
| Pale Gold `#E9D9AE` | Unreadable as text | Use only behind Midnight Navy text (10.6:1); gold-family text **`#7A5C22`** | Active indicators, counters, eyebrow pills; section numbers |
| Muted Green `#527A65` | 4.4:1 as text | **`#3F6250`** | Success text |
| Warm Amber `#B7833D` | 3.0:1 as text | **`#7A5626`** | Warning text and icons |
| Muted Red `#B65F5F` | 4.0:1 as text | **`#8E4444`** | Error text and icons |
| Slate Grey `#84919A` | 3.0:1 as text | **`#4E5B66`** (5.4:1 on Mist) | Secondary / helper text |

Focus rings use Midnight Navy (Pale Gold on the Steel Blue bars).

---

## 2. Typography system

**DM Sans + Inter**

- **DM Sans** (primary brand typeface): headings, page titles, dashboard metrics and prominent labels. Distinctive, modern and welcoming.
- **Inter** (application / UI typeface): navigation, body text, tables, forms, filters and data. Excellent readability on dense operational screens.

### Typography scale

| Element | Font | Size | Weight |
| --- | --- | --- | --- |
| Main page title | DM Sans | 28–32px | 600 |
| Section heading | DM Sans | 20–24px | 600 |
| Card heading | DM Sans | 16–18px | 600 |
| KPI number | DM Sans | 28–32px | 700 |
| Body text | Inter | 14–16px | 400 |
| Table content | Inter | 13–14px | 400 |
| Navigation | Inter | 14px | 500 |
| Form labels | Inter | 13px | 600 |
| Helper text | Inter | 12px | 400 |
| Button text | Inter | 14px | 600 |

### Typography rules

- Use sentence case instead of uppercase headings.
- Avoid using too many font weights.
- Keep body text at least 14px on desktop application screens.
- Use tabular numbers for guest counts, financial values and dashboard metrics.
- Line height about 1.5 for body text and 1.2 for headings.

---

## 3. Component styling

| Component | Styling |
| --- | --- |
| Cards | Cloud White, 12px radius, subtle shadow |
| Tables | Cloud White, thin dividers, navy text |
| Sidebar / navigation bar | Steel Blue, white text, Pale Gold active state |
| Inputs | White background, 1px subtle border, 8px radius |
| Modals | Pure White, 14px radius, soft shadow |
| Navigation icons | Simple outline icons |
| Buttons | 8px radius, medium-to-semibold type |
| Page spacing | 24–32px between major sections |

Examples:

- **Primary button:** "+ Add New Guest" (Steel Blue, white text)
- **Secondary button:** "View Guest History" (Midnight Navy outline / text)
- **Subtle active state:** "Guest Directory" (Pale Gold indicator)
- **Search field:** "Search by guest name, phone or email…" (white, 8px radius)
- **Guest status:** Returning Guest (green) · Needs Attention (amber) · New Guest (neutral)

---

## 4. Brand assets and visual language

**Photography:** warm, natural hotel photography. Real guest spaces, welcoming reception areas and thoughtful hospitality details.

**Brand graphics:** minimal compositions, understated gold accents, clean geometry and plenty of whitespace.

### Logo direction

Wordmark-first identity:

- "HospitalityHub" set in DM Sans SemiBold.
- Midnight Navy wordmark on light backgrounds; white wordmark on Steel Blue backgrounds.
- A simple abstract symbol for connected guest experiences or a welcoming doorway.

### Golden Arc Emblem (app icon)

The app icon is the **Golden Arc Emblem**: a cream serif "H" on a Midnight Navy rounded square, crossed by a Pale Gold arc, with a thin gold border. The arc connects the two uprights, standing for one guest connected across properties.

| File | Use |
| --- | --- |
| `brand/HospitalityHub Golden Arc Emblem.png` | Master artwork (1254 × 1254) |
| `docs/icons/icon-192.png`, `icon-512.png` | PWA icon, header logo; rounded, transparent corners |
| `docs/icons/icon-maskable-512.png` | Android adaptive icon; full bleed, emblem inside the 80% safe zone |
| `docs/icons/apple-touch-icon.png` | iOS home screen (180 × 180, opaque; iOS rounds it) |
| `docs/icons/favicon-64.png` | Browser tab |

Keep clear space around the emblem of at least a quarter of its width. Don't recolor, stretch or add effects to it.

### Hero image

`brand/Connected Hospitality, Elevated Guest Experiences.png` is the key visual: a warm, calm hotel front desk with the wordmark, the tagline, and a "Returning guest" card. The web copies are WebP (`docs/img/`). On phones, a crop showing only the front-desk scene is used, because the image's own text would be too small to read.

Because the headline is baked into the image, give it full alt text, and keep the real page heading as HTML text.
- Avoid generic AI sparkles, robotic imagery, or overly elaborate hotel icons.

---

## 5. Design implementation tokens

```css
:root {
  /* HospitalityHub Brand Colors */
  --hh-steel-blue: #718A96;
  --hh-midnight-navy: #17283F;
  --hh-mist: #DCE3E7;
  --hh-pale-gold: #E9D9AE;
  --hh-cloud-white: #F4F5F3;
  --hh-pure-white: #FFFFFF;

  /* Functional Colors */
  --hh-success: #527A65;
  --hh-warning: #B7833D;
  --hh-danger: #B65F5F;
  --hh-neutral: #84919A;
  --hh-border: #D3DCE0;

  /* Typography */
  --hh-font-heading: "DM Sans", sans-serif;
  --hh-font-body: "Inter", sans-serif;

  /* Typography Scale */
  --hh-text-xs: 12px;
  --hh-text-sm: 14px;
  --hh-text-base: 16px;
  --hh-text-lg: 18px;
  --hh-text-xl: 24px;
  --hh-text-2xl: 32px;

  /* Layout */
  --hh-radius-sm: 8px;
  --hh-radius-md: 12px;
  --hh-radius-lg: 14px;

  /* Shadows */
  --hh-shadow-card: 0 2px 8px rgba(23, 40, 63, 0.06);
  --hh-shadow-modal: 0 8px 28px rgba(23, 40, 63, 0.12);
}
```

Google Fonts:

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
```

---

## 6. Final brand direction

**HospitalityHub: Every Guest. Every Stay. Connected.**
A connected guest experience platform for modern hospitality operations.

Steel Blue · Midnight Navy · Mist · Pale Gold · Cloud White · Pure White
DM Sans + Inter
