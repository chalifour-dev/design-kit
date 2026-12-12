// GENERATED FILE. DO NOT EDIT.
// Source: design-system/tokens/src. Regenerate with `design generate`.
// Source hash: cbd2a744d7647e336b9cd895e05a2dbd0012bf319695a4baae9b972c35407619

/** Tokens every theme shares. Lengths are CSS px, durations ms. */
export const shared = Object.freeze({
  "duration": {
    "fast": 120,
    "medium": 220
  },
  "easing": {
    "standard": [
      0.2,
      0,
      0,
      1
    ]
  },
  "radius": {
    "sm": 4,
    "md": 8,
    "full": 999
  },
  "space": {
    "xs": 4,
    "sm": 8,
    "md": 12,
    "lg": 16,
    "xl": 24,
    "xxl": 32
  },
  "type": {
    "title": {
      "fontSize": 20,
      "fontWeight": 600,
      "lineHeight": 1.25,
      "letterSpacing": -0.01
    },
    "body": {
      "fontSize": 16,
      "fontWeight": 400,
      "lineHeight": 1.5,
      "letterSpacing": 0
    },
    "label": {
      "fontSize": 14,
      "fontWeight": 600,
      "lineHeight": 1.25,
      "letterSpacing": 0
    }
  }
});

/** The dark theme's tokens. */
export const dark = Object.freeze({
  "color": {
    "canvas": "#0C0E10",
    "surface": "#16191D",
    "ink": "#F5F6F7",
    "ink2": "#B4B9C0",
    "stroke": "#3A3F47",
    "accent": "#5AA2FF",
    "onAccent": "#0C0E10",
    "danger": "#FF7A7A",
    "success": "#4FD18B",
    "scrim": "#00000099"
  },
  "elevation": {
    "floating": [
      {
        "color": "#00000066",
        "offsetX": 0,
        "offsetY": 1,
        "blur": 2,
        "spread": 0
      },
      {
        "color": "#000000A6",
        "offsetX": 0,
        "offsetY": 12,
        "blur": 32,
        "spread": -10
      }
    ]
  }
});

/** The light theme's tokens. */
export const light = Object.freeze({
  "color": {
    "canvas": "#FFFFFF",
    "surface": "#F5F6F7",
    "ink": "#16191D",
    "ink2": "#6B727D",
    "stroke": "#E8EAED",
    "accent": "#1F5FD1",
    "onAccent": "#FFFFFF",
    "danger": "#C62828",
    "success": "#1B7F4B",
    "scrim": "#09090B66"
  },
  "elevation": {
    "floating": [
      {
        "color": "#09090B0F",
        "offsetX": 0,
        "offsetY": 1,
        "blur": 2,
        "spread": 0
      },
      {
        "color": "#09090B2E",
        "offsetX": 0,
        "offsetY": 12,
        "blur": 32,
        "spread": -10
      }
    ]
  }
});

export const themes = Object.freeze({ dark, light });
