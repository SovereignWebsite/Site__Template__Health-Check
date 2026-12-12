const briefs = [
  {
    aim: 'Make the first answer feel easy.',
    audience: 'A first-time visitor on an iPad wants to try Sam’s fictional check-in and understand where the answers go.',
    mood: ['Warm morning light', 'Quiet editorial rhythm', 'Room to pause'],
    voice: 'Offer one small invitation at a time. “Try a sample visit. You can review all 18 answers at any point.”',
    type: 'Set the opening line in a generous book serif with a single italic phrase. Use a 17 px system sans for questions and keep units beside values.',
    composition: 'Pair the invitation and one primary action with an equal expanse of landscape. In each chapter, give the questions the wider column. Keep the next action within easy reach on a portrait iPad.',
    imagery: 'Use the Clay sunrise SVG. Frame the coral sun just above the water and let the dark foreground leaves enter from the left. On a narrow screen, crop the sky first and keep the horizon.',
    motion: 'Crossfade the landscape once on a chapter change. Keep the answer controls still. Switch scenes instantly when reduced motion is on.',
    do: [
      'Identify Sam and the fictional answers before the first tap.',
      'Keep a direct route to the full visit from each chapter.',
      'Preserve edits when the visitor goes back.'
    ],
    avoid: [
      'A sign-in request before the sample',
      'Text laid over the sunrise',
      'Language that grades a person’s habits'
    ],
    test: 'Ask a newcomer to set Sam’s sleep to eight hours, move on and go back. Can they find the retained answer and explain what a reload would do?'
  },
  {
    aim: 'Make every change traceable to a visit.',
    audience: 'A returning visitor wants to compare one measure across six fictional visits and check today’s draft against an earlier entry.',
    mood: ['Carbon and mint', 'Analytical precision', 'Measured calm'],
    voice: 'Report the observation and its unit. Leave interpretation to the reader. “Visit 6 recorded 7 hours of sleep.”',
    type: 'Use tabular numerals for aligned values and a large figure for the selected visit. Keep the unit legible at body size. Label each visit directly.',
    composition: 'Give the seven points two thirds of the width. Anchor the detail panel beside them and keep the metric switch above the plot. On narrow screens, place the selected value immediately below the chart.',
    imagery: 'Draw the infographic from the visit data. Use equal visit spacing, a zero baseline and explicit values. Mint identifies the selection on Carbon. Repeat it in the visit label and a visible outline.',
    motion: 'Update the selected point and detail together. Keep the baseline steady. Change metrics instantly so intermediate values never appear as observations.',
    do: [
      'Distinguish the editable draft from the six past visits.',
      'Make every point operable by tap and keyboard.',
      'Read the metric, visit, value and unit together to screen readers.'
    ],
    avoid: [
      'A clinical verdict inferred from a trend',
      'A truncated axis that exaggerates change',
      'Values available only on hover'
    ],
    test: 'Ask someone to compare sleep in visit 6 with the untouched draft using a keyboard. They should find 7 and 7.5 hours and identify the half-hour difference.'
  },
  {
    aim: 'Let people start with the topic they recognise.',
    audience: 'A visitor with a specific correction in mind wants to find a topic, edit one sample answer and return to the same place.',
    mood: ['Playful clay miniatures', 'Iris violet', 'Curiosity at your own pace'],
    voice: 'Use short, friendly invitations and concrete names. “Where shall we begin? Pick a topic to change Sam’s answers.”',
    type: 'Give each topic a short, prominent title and a smaller question count on its own line. Keep names readable when text size doubles.',
    composition: 'Arrange five individually tappable scenes around the topic names. Allow the pictures to vary in width. Keep each caption, count and action together on a solid surface.',
    imagery: 'Split worlds.webp at the midpoint on each axis. The top row holds the moonlit bed and alpine bike trail. The lower row holds berries and water, then the yellow alarm clock. Use orchard.webp for Wellbeing, keeping the lavender canopy and floating island in frame.',
    motion: 'Give the pressed scene a brief outline and open its questions. Return focus to the same scene on close. Reveal the gallery once with a gentle stagger and a glint of light. Leave the artwork still during edits.',
    do: [
      'Let any topic open first.',
      'Use one accessible button for each image and caption pair.',
      'Keep Review visit available after every edit.'
    ],
    avoid: [
      'A sliver of the next image at a crop edge',
      'An illustration as the only topic label',
      'Reward badges on sensitive answers'
    ],
    test: 'Ask a visitor to start in Food and drink, set water to eight glasses and open Sleep. Can they return to the berries and find eight glasses still selected?'
  },
  {
    aim: 'Make the boundary of a shared copy visible.',
    audience: 'A person preparing a fictional report wants to include only two answers and check exactly what a reader would see.',
    mood: ['Ink black', 'Signal yellow', 'Explicit control'],
    voice: 'State the consequence in plain language. “Two answers included. Sixteen stay out of this copy. Nothing has been sent.”',
    type: 'Give the included count bold, tabular figures. Use plain sentence case for the questions, answer values and exclusions. Keep every consequence as readable as the action.',
    composition: 'Pair the full checklist with a separate reader preview. Keep the count and review action close together. On small screens, make the preview easy to reach from the current selection.',
    imagery: 'Build an 18-cell graphic in question order. Use a bold yellow fill and a check for each selected answer in High contrast. Give excluded cells an outline and repeat the count in text.',
    motion: 'Change the check, graphic and preview in the same interaction. Announce the new count once. Keep the checklist at its current scroll position.',
    do: [
      'Begin with zero answers selected.',
      'Show the exact readable copy before simulated access starts.',
      'Explain that a retained copy can survive the removal of access.'
    ],
    avoid: [
      'An automatically selected sensitive answer',
      'Colour as the only indication of inclusion',
      'An original answer visible behind the reader’s copy'
    ],
    test: 'Ask someone to share sleep hours and energy in the simulation. Have them verify the two values as a reader, change the original and confirm the report stayed fixed.'
  },
  {
    aim: 'Keep each answer beside its question from screen to paper.',
    audience: 'A programme coordinator reviewing a sample form needs to correct one value and print all 18 fictional answers for a walkthrough.',
    mood: ['Lagoon blue-green', 'Crisp white paper', 'Formal and restrained'],
    voice: 'Write like a clear office form. Name the record and the scope of the action. “Print all 18 sample answers.”',
    type: 'Use numbered section headings, regular question text and semibold values aligned at the right edge. Check the print size on real paper and keep numbers with their units.',
    composition: 'Use two balanced columns with five sections and a clear reading order. Put Edit beside its section heading. Stack the sections in a single column when space is tight.',
    imagery: 'Use blue-green rules, generous white margins and aligned rows as the graphic language. Print in dark ink on white. Keep section boundaries visible in greyscale.',
    motion: 'Open the section editor in place and return to its heading after the edit. Keep the surrounding sheet still and print a stable, fully expanded record.',
    do: [
      'Identify the sample and the full answer count on the printout.',
      'Keep a question and its complete answer on the same page.',
      'Remove navigation and editing controls from print.'
    ],
    avoid: [
      'Unlabelled units in the value column',
      'Page breaks immediately below a heading',
      'A print action that suggests a selective reader report'
    ],
    test: 'Ask a coordinator to change the walking estimate to 10,000 steps a day and open A4 print preview. Can they locate the correction, count all 18 answers and identify the record as fictional?'
  }
]
