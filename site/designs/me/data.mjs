// Snapshot of site/data/questions.json and the four fictional visits.
export const questions=[
 {
  "id": "sleep_hours",
  "section": "Sleep",
  "text": "On a usual night, how many hours do you sleep?",
  "type": "number",
  "min": 0,
  "max": 16,
  "step": 0.5,
  "unit": "hours",
  "typical": {
   "min": 7,
   "max": 9
  },
  "confidential": false
 },
 {
  "id": "sleep_quality",
  "section": "Sleep",
  "text": "How would you rate your sleep quality?",
  "type": "scale",
  "min": 1,
  "max": 5,
  "step": 1,
  "unit": "1 to 5",
  "labels": {
   "min": "Very poor",
   "max": "Very good"
  },
  "typical": {
   "min": 3,
   "max": 5
  },
  "confidential": false
 },
 {
  "id": "wake_rested",
  "section": "Sleep",
  "text": "Do you usually wake feeling rested?",
  "type": "boolean",
  "unit": "",
  "confidential": false
 },
 {
  "id": "exercise_days",
  "section": "Activity",
  "text": "On how many days a week do you exercise for 30 minutes or more?",
  "type": "number",
  "min": 0,
  "max": 7,
  "step": 1,
  "unit": "days a week",
  "typical": {
   "min": 3,
   "max": 7
  },
  "confidential": false
 },
 {
  "id": "steps_estimate",
  "section": "Activity",
  "text": "Roughly how many steps do you walk on a usual day?",
  "type": "number",
  "min": 0,
  "max": 40000,
  "step": 500,
  "unit": "steps a day",
  "typical": {
   "min": 5000,
   "max": 40000
  },
  "confidential": false
 },
 {
  "id": "sitting_hours",
  "section": "Activity",
  "text": "How many hours a day do you spend sitting?",
  "type": "number",
  "min": 0,
  "max": 20,
  "step": 0.5,
  "unit": "hours a day",
  "typical": {
   "min": 0,
   "max": 8
  },
  "confidential": false
 },
 {
  "id": "fruit_veg_portions",
  "section": "Food and drink",
  "text": "How many portions of fruit and vegetables do you eat on a usual day?",
  "type": "number",
  "min": 0,
  "max": 15,
  "step": 1,
  "unit": "portions a day",
  "typical": {
   "min": 5,
   "max": 15
  },
  "confidential": false
 },
 {
  "id": "water_glasses",
  "section": "Food and drink",
  "text": "How many glasses of water do you drink on a usual day?",
  "type": "number",
  "min": 0,
  "max": 20,
  "step": 1,
  "unit": "glasses a day",
  "typical": {
   "min": 6,
   "max": 12
  },
  "confidential": false
 },
 {
  "id": "caffeine_drinks",
  "section": "Food and drink",
  "text": "How many caffeinated drinks do you have on a usual day?",
  "type": "number",
  "min": 0,
  "max": 15,
  "step": 1,
  "unit": "drinks a day",
  "typical": {
   "min": 0,
   "max": 4
  },
  "confidential": false
 },
 {
  "id": "meal_pattern",
  "section": "Food and drink",
  "text": "How regular are your mealtimes?",
  "type": "choice",
  "options": [
   {
    "value": "regular",
    "label": "Mostly regular"
   },
   {
    "value": "mixed",
    "label": "Sometimes regular"
   },
   {
    "value": "irregular",
    "label": "Mostly irregular"
   }
  ],
  "unit": "",
  "confidential": false
 },
 {
  "id": "alcohol_units",
  "section": "Habits",
  "text": "How many units of alcohol do you drink in a usual week?",
  "type": "number",
  "min": 0,
  "max": 100,
  "step": 1,
  "unit": "units a week",
  "typical": {
   "min": 0,
   "max": 14
  },
  "confidential": true
 },
 {
  "id": "smoking",
  "section": "Habits",
  "text": "Do you currently smoke or vape?",
  "type": "boolean",
  "unit": "",
  "confidential": true
 },
 {
  "id": "screen_time_hours",
  "section": "Habits",
  "text": "Outside work, how many hours a day do you spend on screens?",
  "type": "number",
  "min": 0,
  "max": 20,
  "step": 0.5,
  "unit": "hours a day",
  "typical": {
   "min": 0,
   "max": 4
  },
  "confidential": false
 },
 {
  "id": "stress",
  "section": "Wellbeing",
  "text": "Over the last two weeks, how stressed have you felt?",
  "type": "scale",
  "min": 1,
  "max": 5,
  "step": 1,
  "unit": "1 to 5",
  "labels": {
   "min": "Not at all",
   "max": "Very"
  },
  "typical": {
   "min": 1,
   "max": 3
  },
  "confidential": true
 },
 {
  "id": "mood",
  "section": "Wellbeing",
  "text": "Over the last two weeks, how would you rate your mood?",
  "type": "scale",
  "min": 1,
  "max": 5,
  "step": 1,
  "unit": "1 to 5",
  "labels": {
   "min": "Very low",
   "max": "Very good"
  },
  "typical": {
   "min": 3,
   "max": 5
  },
  "confidential": true
 },
 {
  "id": "energy",
  "section": "Wellbeing",
  "text": "How would you rate your energy on a usual day?",
  "type": "scale",
  "min": 1,
  "max": 5,
  "step": 1,
  "unit": "1 to 5",
  "labels": {
   "min": "Very low",
   "max": "Very high"
  },
  "typical": {
   "min": 3,
   "max": 5
  },
  "confidential": false
 },
 {
  "id": "social_contact",
  "section": "Wellbeing",
  "text": "How often do you talk with friends or family?",
  "type": "choice",
  "options": [
   {
    "value": "most_days",
    "label": "Most days"
   },
   {
    "value": "weekly",
    "label": "A few times a week"
   },
   {
    "value": "rarely",
    "label": "Rarely"
   }
  ],
  "unit": "",
  "confidential": false
 },
 {
  "id": "outdoor_minutes",
  "section": "Wellbeing",
  "text": "How many minutes a day do you spend outdoors?",
  "type": "number",
  "min": 0,
  "max": 600,
  "step": 5,
  "unit": "minutes a day",
  "typical": {
   "min": 20,
   "max": 600
  },
  "confidential": false
 }
]
export const visits=[
 {
  "label": "Visit 1",
  "answers": {
   "sleep_hours": {
    "state": "value",
    "value": 6.5
   },
   "sleep_quality": {
    "state": "value",
    "value": 3
   },
   "wake_rested": {
    "state": "value",
    "value": false
   },
   "exercise_days": {
    "state": "value",
    "value": 2
   },
   "steps_estimate": {
    "state": "value",
    "value": 5000
   },
   "sitting_hours": {
    "state": "value",
    "value": 8
   },
   "fruit_veg_portions": {
    "state": "value",
    "value": 3
   },
   "water_glasses": {
    "state": "value",
    "value": 5
   },
   "caffeine_drinks": {
    "state": "value",
    "value": 2
   },
   "meal_pattern": {
    "state": "value",
    "value": "mixed"
   },
   "alcohol_units": {
    "state": "value",
    "value": 0
   },
   "smoking": {
    "state": "value",
    "value": false
   },
   "screen_time_hours": {
    "state": "value",
    "value": 3.5
   },
   "stress": {
    "state": "value",
    "value": 3
   },
   "mood": {
    "state": "value",
    "value": 3
   },
   "energy": {
    "state": "value",
    "value": 3
   },
   "social_contact": {
    "state": "value",
    "value": "weekly"
   },
   "outdoor_minutes": {
    "state": "value",
    "value": 25
   }
  }
 },
 {
  "label": "Visit 2",
  "answers": {
   "sleep_hours": {
    "state": "value",
    "value": 7
   },
   "sleep_quality": {
    "state": "value",
    "value": 4
   },
   "wake_rested": {
    "state": "value",
    "value": true
   },
   "exercise_days": {
    "state": "value",
    "value": 0
   },
   "steps_estimate": {
    "state": "value",
    "value": 2500
   },
   "sitting_hours": {
    "state": "value",
    "value": 10
   },
   "fruit_veg_portions": {
    "state": "value",
    "value": 4
   },
   "water_glasses": {
    "state": "value",
    "value": 6
   },
   "caffeine_drinks": {
    "state": "value",
    "value": 1
   },
   "meal_pattern": {
    "state": "value",
    "value": "regular"
   },
   "alcohol_units": {
    "state": "value",
    "value": 1
   },
   "smoking": {
    "state": "value",
    "value": false
   },
   "screen_time_hours": {
    "state": "value",
    "value": 2
   },
   "stress": {
    "state": "value",
    "value": 4
   },
   "mood": {
    "state": "value",
    "value": 2
   },
   "energy": {
    "state": "value",
    "value": 3
   },
   "social_contact": {
    "state": "value",
    "value": "most_days"
   },
   "outdoor_minutes": {
    "state": "value",
    "value": 10
   }
  }
 },
 {
  "label": "Visit 3",
  "answers": {
   "sleep_hours": {
    "state": "value",
    "value": 6
   },
   "sleep_quality": {
    "state": "value",
    "value": 2
   },
   "wake_rested": {
    "state": "value",
    "value": false
   },
   "exercise_days": {
    "state": "value",
    "value": 4
   },
   "steps_estimate": {
    "state": "value",
    "value": 9000
   },
   "sitting_hours": {
    "state": "value",
    "value": 6.5
   },
   "fruit_veg_portions": {
    "state": "value",
    "value": 5
   },
   "water_glasses": {
    "state": "value",
    "value": 8
   },
   "caffeine_drinks": {
    "state": "value",
    "value": 3
   },
   "meal_pattern": {
    "state": "value",
    "value": "irregular"
   },
   "alcohol_units": {
    "state": "value",
    "value": 3
   },
   "smoking": {
    "state": "value",
    "value": false
   },
   "screen_time_hours": {
    "state": "value",
    "value": 4
   },
   "stress": {
    "state": "value",
    "value": 2
   },
   "mood": {
    "state": "value",
    "value": 4
   },
   "energy": {
    "state": "value",
    "value": 2
   },
   "social_contact": {
    "state": "value",
    "value": "weekly"
   },
   "outdoor_minutes": {
    "state": "value",
    "value": 65
   }
  }
 },
 {
  "label": "Visit 4",
  "answers": {
   "sleep_hours": {
    "state": "value",
    "value": 7.5
   },
   "sleep_quality": {
    "state": "value",
    "value": 3
   },
   "wake_rested": {
    "state": "value",
    "value": true
   },
   "exercise_days": {
    "state": "value",
    "value": 3
   },
   "steps_estimate": {
    "state": "value",
    "value": 6500
   },
   "sitting_hours": {
    "state": "value",
    "value": 7
   },
   "fruit_veg_portions": {
    "state": "value",
    "value": 4
   },
   "water_glasses": {
    "state": "value",
    "value": 7
   },
   "caffeine_drinks": {
    "state": "value",
    "value": 1
   },
   "meal_pattern": {
    "state": "value",
    "value": "mixed"
   },
   "alcohol_units": {
    "state": "value",
    "value": 0
   },
   "smoking": {
    "state": "value",
    "value": false
   },
   "screen_time_hours": {
    "state": "value",
    "value": 2.5
   },
   "stress": {
    "state": "value",
    "value": 3
   },
   "mood": {
    "state": "value",
    "value": 4
   },
   "energy": {
    "state": "value",
    "value": 4
   },
   "social_contact": {
    "state": "value",
    "value": "most_days"
   },
   "outdoor_minutes": {
    "state": "value",
    "value": 45
   }
  }
 }
]
