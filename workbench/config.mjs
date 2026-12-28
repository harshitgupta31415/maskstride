export const config={
  "slug": "maskstride",
  "fields": [
    {
      "id": "source",
      "kind": "image",
      "label": "Source photo"
    },
    {
      "id": "auto",
      "label": "Threshold mode",
      "value": "auto",
      "kind": "select",
      "options": [
        [
          "auto",
          "Automatic · Otsu"
        ],
        [
          "fixed",
          "Manual"
        ]
      ]
    },
    {
      "id": "cut",
      "label": "Manual cutoff",
      "value": 120,
      "kind": "number",
      "min": 0,
      "max": 255,
      "step": 1
    },
    {
      "id": "polarity",
      "label": "Foreground",
      "value": "light",
      "kind": "select",
      "options": [
        [
          "light",
          "Bright"
        ],
        [
          "dark",
          "Dark"
        ]
      ]
    },
    {
      "id": "min",
      "label": "Minimum area in pixels",
      "value": 10,
      "kind": "number",
      "min": 1,
      "max": 4194304,
      "step": 1
    }
  ]
}
