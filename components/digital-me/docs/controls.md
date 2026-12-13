# Movement and immersive rehearsal

The 3D surface accepts direct touch, mouse and keyboard input. Controls operate on the camera only. Changing the viewpoint leaves the selected answers unchanged.

| Action | Touch | Mouse | Keyboard with focus on the 3D view |
| --- | --- | --- | --- |
| Turn the view | Drag with one finger | Drag | Arrow keys |
| Move closer or further away | Pinch around the point of interest | Wheel over the point of interest | Plus or minus |
| Move the camera sideways or vertically | Drag with two fingers | Shift and drag | Shift and arrow keys |
| Choose a marker | Tap | Click | Tab to the corresponding control and press Enter |
| Restore the view | Use the reset control | Use the reset control | Home, R or 0 |

For example, select a reported area, zoom towards the illustrated marker, then turn or pan the figure. A pinch keeps the point under the fingers in place on the camera's focus plane. Release both fingers before tapping another marker. Standard browser zoom shortcuts retain their normal behaviour.

## Immersive VR

The optional immersive presentation requires a secure page, an immersive WebXR session with local floor tracking and a compatible headset. The browser may require permission. The viewer requests a session only through an explicit action. It can still show the regular view if the browser or device declines the request.

The immersive scene places the subject's centre 1.3 metres above the reference floor and 2.2 metres ahead of the initial origin. This is a presentation scale. It represents no measurement of the visitor. A separate headset camera preserves the regular view. Up to two controller rays can point at markers. A label above the scene shows the focused marker. Selecting a marker exits the immersive session and opens its details in the regular interface. Native headset controls can end the session without selecting anything. The initial immersive preview displays one scene at a time. Visit, topic and theme controls remain on the regular page.

On disposal, release the ordinary controls and abort the session signal passed to enterVR. Starting a session can reject when the device lacks floor tracking, the user declines, or the page loses permission. The host resumes its regular rendering loop after a rejection or a session ending. A user who accepts a pending browser prompt after disposal should see the new session close immediately.

## Scope of checks

Isolated Chromium checks exercised drag, tap, wheel, keyboard, close focus, touch drag, touch pinch, pointer cancellation, disposal and the unsupported-VR path. They issued no browser requests. Touch was simulated. Before release, repeat on a physical iPad in both orientations and a tracked headset. Verify controller aiming, readable in-world labels, the return to the selected answer, system exit, repeated entry, denied permissions and disposal during the permission prompt. Measure headset frame times on that hardware.
