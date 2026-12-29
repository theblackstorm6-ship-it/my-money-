# iPhone PWA interaction (3.5.1)

The viewport remains `width=device-width,initial-scale=1,viewport-fit=cover`. There is no `maximum-scale`, `user-scalable=no`, gesture cancellation, or global touch-event prevention.

Installed mode is detected using the display-mode media query or Safari's `navigator.standalone`. In standalone mode, CSS `touch-action: pan-x pan-y` asks the browser to allow scrolling without browser pinch/double-tap magnification. Safari tabs keep their normal page zoom. Interactive controls use `manipulation` to avoid double-tap delays while retaining pinch zoom wherever their ancestors permit it.

Installed Settings includes **Allow pinch zoom**, which switches to `manipulation` and restores browser pinch magnification. The device-only preference does not touch financial records. Native iOS accessibility Zoom, VoiceOver, selection, keyboard navigation, and Normal/Large/Extra Large text controls are not disabled. No user-agent sniffing or accessibility detection is used.

Safe-area padding protects the top cutout, landscape edges and home indicator. Navigation stays fixed and centered, with room reserved below content. VisualViewport resize/focus signals constrain modal height and temporarily hide navigation during an apparent software-keyboard occlusion. Scale changes from intentional magnification do not trigger that keyboard handling. No focus, selection, dropdown, touchmove or scrolling events are cancelled. Inputs remain at least 16px. Reduced-motion preferences are respected.

**Limits:** CSS gesture behavior depends on the iOS/WebKit version; iOS may override it for accessibility. The app does not promise an absolute zoom lock. Chromium iPhone emulation tests cover layout, scrolling, settings persistence and simulated keyboard viewport signals; these cannot verify a physical iPhone keyboard, Dynamic Island insets, OS accessibility Zoom, or Safari gesture behavior. Validate those on the installed iPhone, including both orientations, all text sizes, notes editing, dropdowns and modal close/save controls. No database migration is required.
