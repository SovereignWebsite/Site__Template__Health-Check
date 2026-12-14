# Feedback, 14 Dec 2026 ~12:45Z: sign in first, a status dashboard, one scale

Dinis showed the live template to someone who tracks their own health with another app, and sent six screenshots with what they found. This file keeps his words (quoted) and what each one asks, so every agent working on the health check reads the same thing. Owners are in the plan (docs/2026-12-13-data-points-plan.md, B15 to B20) and in the note to ChatGPT (docs/keeper/cl-1.health.template/to-cg-1.md, Note-HT-5).

## 1. Home page: the main button signs in (B15)

"in the main button there ... is the try me, and actually it should be the login, right? Because the synthetic users should kind of be almost a side effect ... the main thing is that you want to go to the user to log in ... So you try by logging in ... that should be the first step ... the moment is a bit confusing ... What's the next part there?"

- The main button on the home page is Sign in with Google. Trying it with sample data stays, as a secondary link.
- After the button, the page says plainly what happens next.

## 2. After sign-in: the current situation first (B16)

"the post login page ... is that it's almost like, what is this? What am I seeing? What's the next step? What's going on?"

"the first page should be about, this is the current situation. It should not [be] about receiving information. It should be about, this is the status. And by the way, here's the thing, here's the stuff."

"the start check ... maybe needing a word for it. It's almost like add your information ... Add, provide information, fill this in ... it's okay to then click on things and go into it"

"we should try to show a sort of a visual representation of what it is, because also this becomes a dashboard ... dashboard to see almost every data that we collect should be available here. The coolest thing is that the digital me ... we need a way to see all of it"

"open your history ... You should see the history here ... You should see the information here ... Because that's very important."

- The first page after sign-in is a dashboard of the current status: Digital Me with the latest values, the history over time, and every kind of data collected, each with its date.
- "Start check" becomes an action named for what it does, such as "Add information".
- Clicking any part opens it for detail or editing.

## 3. Digital Me: front, back and inside in one view (B17)

"that's why I like the 3D view, because I think the 3D view will allow us to see both the back, the front and inside in one go ... ask ChatGPT to help with this ... at the moment I need to click on each of these ... So I don't think this is still working"

"those dots above are weird" (the small pink and yellow markers above the rings on the body, screenshot 6).

- One view that shows the front, back and inside at once (3D, rotating), and keeps tapping an area to select it.
- The extra markers above the rings go; one mark per area carries its value.

## 4. One scale from 0 to 10 per area (B18)

"from weakness, stiffness, and pain, the way I look at this is that's the spectrum. So I would actually say that 0 to 1 and 2 is weakness, 3, 4, 5, 6 is stiffness, 7, 8, 9, 10 is pain. Because ... it's weird to have pain and no stiffness ... maybe on head, like you said, pain ... we have different metrics for each of those ... but those metrics should all be inside the scale from 0 to 10."

- Each body area gets one rating from 0 to 10, read as a spectrum: 0 to 2 weakness, 3 to 6 stiffness, 7 to 10 pain.
- An area can use a shorter set where the others make no sense (the head: pain), but every metric sits inside the same 0 to 10 scale.
- Ratings already saved as separate pain, stiffness and weakness entries stay readable; how they show on the new scale is part of the design.

## 5. Navigation and loading: the page you chose, data loaded once (B19)

"I just click on history and I got the pop-up ... Can you see how I didn't go into history? ... remember that I clicked on history, but now I'm still on review, which is confusing"

"we should be loading these once ... we should be putting all this data here, and also ... some of this stuff we can store in local storage."

- Choosing History (or any page) opens that page; any sign-in or loading step shows on it, not on the page before.
- After sign-in the data is read from Drive once and shared by every page.
- A copy may be kept in this browser to open faster. Plan: keep the rows exactly as read, still encrypted, so the data key is still needed to read them; End session removes the copy.

## 6. Admin: a timeline of every request (B20)

"can you add a whole section to the admin where I want to see exactly what's going on here ... I want the timeline, and I want to understand in detail every single request that is made and everything that we're loading from the data points on the multiple activities, because we need to benchmark it"

"I should have a link to the admin section from here"

- A page under /admin/ with a timeline of the visit: each request to Google (what, when, how long, how big), each decryption and each page drawn, kept in this browser only and never sent anywhere. No health values: addresses, sizes and timings only.
- A link to /admin/ from the signed-in page.

## Also asked

- ChatGPT does a full pass on the whole workflow again, then designs for the dashboard, the 3D Digital Me and the single scale (Note-HT-5).
- The SovereignWeb logo links to https://sovereignwebsite.org/ (sovereignweb.site shows a certificate error; reported to cl-1.infra).
