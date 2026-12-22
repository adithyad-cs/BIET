/*
 * Shared client library (docs/02 §3): API client, graph cache, i18n, formatters, toasts, origin helpers,
 * icon sprite and the floor-plan renderer used by all three pages (docs/05 §8).
 * Pure helpers are exported UMD-style as BW so Node tests can load them.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.BW = api;
  }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var HAS_DOM = typeof document !== 'undefined' && typeof window !== 'undefined';

  // ---------------------------------------------------------------- i18n dictionary (docs/05 §11; Kannada pending Gate A7)

  var I18N = {
    en: {
      'lang.toggle': 'EN / ಕನ್ನಡ',
      'lang.label': 'Language',
      'lang.en': 'EN',
      'lang.kn': 'ಕನ್ನಡ',
      'brand.name': 'BIET Davangere',
      'brand.dept': 'Dept. of CSE',
      'brand.short': 'BIET · CSE',
      'brand.app': 'CSE Wayfinding',
      'nav.overview': 'Overview',
      'nav.floors': 'Floors',
      'nav.safety': 'Safety',
      'nav.about': 'About',
      'nav.skip': 'Skip to main content',
      'cta.plaques': 'Print Floor QR Plaques',
      'cta.navigator': 'Launch Navigator →',
      'cta.navigator_short': 'Navigator →',
      'hero.subtitle': 'ಕನ್ನಡದಲ್ಲೂ ಮಾರ್ಗದರ್ಶನ — QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ಧ್ವನಿಯಲ್ಲಿ ಕೇಳಿ.',
      'hero.line1': 'Find any room.',
      'hero.line2': 'Reach the safest exit.',
      'hero.lead': 'Scan a QR plaque to see exactly where you are, then follow clear directions in English or ಕನ್ನಡ: step-free when you need it, and rerouted around crowds and hazards as they happen.',
      'hero.facts': '{qr} QR plaques · {floors} floors · Step-free routes on every floor',
      'hero.pause': 'Pause background video',
      'hero.play': 'Play background video',
      'qs.label': 'Where are you?',
      'qs.loading': 'Loading locations…',
      'qs.launch': 'Launch Live Map →',
      'pill.voice': 'Voice Assistant',
      'pill.qr': 'Simulate Entrance QR',
      'pill.emergency': 'Emergency Exit Demo',
      'preview.overline': 'LIVE PREVIEW',
      'preview.title': 'Routes from the Ground Entrance',
      'preview.route': '{d} m · about {min} min · via {via}',
      'preview.route_flat': '{d} m · about {min} min',
      'preview.aria': 'Route from {start} to {dest}: {d} metres, via {via}',
      'preview.aria_flat': 'Route from {start} to {dest}: {d} metres',
      'preview.chips': 'Sample destinations',
      'preview.badges': 'Highlights',
      'preview.anchors': '{n} QR anchors',
      'preview.evac': 'Step-free & ≤ 2 s evacuation',
      'preview.voice': 'EN / ಕನ್ನಡ Voice AI',
      'preview.unavailable': 'Live preview unavailable. The navigator still works offline once opened.',
      'dest.a245': 'Class Room',
      'dest.hod': 'H.O.D',
      'dest.aryabhata': 'Aryabhata Seminar Hall',
      'dest.drawing': 'Drawing Hall',
      'land.brand': 'BIET · CSE',
      'land.brand_sub': 'Wayfinding',
      'land.open_map': 'Open map →',
      'land.title': 'Find any room on the CSE floor.',
      'land.lead': 'Search a classroom, staff room or hall on the second floor of the Administrative Block and get step-by-step directions — or the safest way out.',
      'land.search_label': 'Search a room, office or hall',
      'land.search_placeholder': 'Try “A245”, “HoD” or “Aryabhata”',
      'land.results': 'Matching rooms',
      'land.no_match': 'No room matches that. Try a room number.',
      'land.emergency': 'Emergency? Find the nearest exit',
      'land.rooms': 'Rooms on this floor',
      'land.no_rooms': 'No rooms are mapped on this floor yet — only the staircases and the lift.',
      'land.from_entrance': 'Walking distance from the Ground Entrance',
      'land.why': 'Made for every visitor',
      'land.f1.title': 'Step-free when you need it',
      'land.f1.body': 'Switch to step-free and the route uses the lift, never a stair or a step — and it tells you which rooms sit behind steps.',
      'land.f2.title': 'Ask in English or ಕನ್ನಡ',
      'land.f2.body': 'Say “Where is A245?” or “Staff room ellide?” and hear the way spoken back.',
      'land.f3.title': 'The safest way out',
      'land.f3.body': 'In an emergency the map leads you down and out, around smoke and blocked corridors — even offline.',
      'land.links': 'Get around',
      'land.emergency_link': 'Emergency exit',
      'land.staff': 'Staff: print location plaques',
      'explore.title': 'Explore the Administrative Block',
      'explore.lead': 'The second floor is drawn from the official CAD plan (Adm-2Flr). The ground and first floors show only the staircases and the lift until their CAD arrives.',
      'explore.tabs': 'Floors of the Administrative Block',
      'explore.open': 'Open this floor →',
      'explore.routes': 'Routes from {start}',
      'explore.legend': 'On this floor',
      'legend.classrooms': 'Classrooms & halls',
      'legend.offices': 'Offices & library',
      'legend.washrooms': 'Washrooms',
      'legend.stairs': 'Stairs',
      'legend.lift': 'Lift',
      'legend.ramp': 'Ramp',
      'legend.refuge': 'Refuge',
      'legend.exits': 'Exits',
      'features.overline': 'FEATURES',
      'features.title': 'Built for first visits and for emergencies',
      'footer.institution': 'Bapuji Institute of Engineering & Technology (BIET), Davangere · Dept. of Computer Science & Engineering',
      'footer.project': 'Smart Indoor Wayfinding and Safe Emergency Route Planning',
      'footer.address': 'BIET, Davangere, Karnataka',
      'footer.links': 'Pages',
      'footer.status': 'System status',
      'footer.emergency': 'In an emergency',
      'footer.reference': 'Second floor from the CAD drawing Adm-2Flr.pdf; ground and first floor CAD, east-wing room numbers and safety sign-offs pending verification.',
      'footer.staff': 'In a real emergency, follow staff instructions and posted signage.',
      'footer.fonts': 'Public Sans and Noto Sans Kannada, SIL Open Font License 1.1',
      'footer.version': 'v{v}',
      'status.online': 'Online',
      'status.degraded': 'Degraded — JSON mode',
      'status.degraded_db': 'Degraded — database unreachable',
      'status.offline': 'Offline',
      'status.mysql': 'MySQL',
      'status.json': 'JSON fallback',
      'status.graph': 'Graph version',
      'status.app': 'App version',
      'status.data': 'Data mode',
      'status.checking': 'Checking…',
      'floor.G': 'Ground floor',
      'floor.short': '{f}',
      'search.label': 'Search for a destination',
      'search.placeholder': 'Where to?',
      'search.empty': 'No match for "{q}". Try a room number like A245, or a name like Aryabhata.',
      'search.option_room': 'Room {room}',
      'search.away': '{d} m away',
      'chip.washroom': 'Washroom',
      'chip.lift': 'Lift',
      'chip.office': 'Department Office',
      'chip.exit': 'Nearest exit',
      'chip.exit_short': 'Exit',
      'chip.office_short': 'H.O.D.',
      'start.qr': 'You Are Here (QR Verified)',
      'start.scanned_now': 'Scanned just now',
      'start.aged': 'Scanned {n} min ago',
      'start.aged_hint': 'Scan again to update',
      'start.manual': 'Manually selected',
      'start.label': 'Start: {name}',
      'start.none': 'Where are you?',
      'start.scan': 'Scan QR',
      'start.map': 'Choose on map',
      'start.pick': 'Pick from list',
      'start.tap_banner': 'Tap your location on the map',
      'start.change': 'Change start',
      'start.badge': 'QR verified · just now',
      'start.unknown': "That location code isn't recognised",
      'start.chip': 'Start',
      'refuge.title': 'You are in {name}',
      'refuge.text': 'If you cannot use the stairs, stay here. Send SOS so the rescue team knows where you are.',
      'profile.label': 'Route type',
      'profile.standard': 'Standard',
      'profile.accessible': 'Step-free',
      'crowd.avoid': 'Avoid crowds',
      'route.to': 'To {name}',
      'route.meta': '{d} m · {t} min · via {via}',
      'route.meta_short': '{d} m · {t} min',
      'route.stepfree': 'Step-free',
      'route.avoiding': 'Avoiding crowd at {zone}',
      'route.crowded': 'Crowded on route',
      'route.local': 'Computed on device',
      'route.start': 'Start',
      'route.steps': 'Steps',
      'route.audio': 'Audio',
      'route.clear': 'Clear route',
      'route.computing': 'Finding the best route…',
      'route.rerouted': 'Rerouted: {reason}. Via {via}, {d} m',
      'route.announce': 'Route to {name}: {d} metres, about {t} minutes, via {via}. {n} steps. First: {first}',
      'route.none_title': 'No route right now',
      'reason.blocked': '{element} is blocked',
      'reason.crowd': 'crowd at {zone}',
      'reason.faster': 'a faster route is clear',
      'reason.status': 'conditions changed',
      'step.of': 'Step {n} of {total} · {d}',
      'step.then': 'Then: {text}',
      'step.prev': 'Previous step',
      'step.next': 'Next step',
      'step.speak': 'Speak',
      'step.list': 'Turn-by-turn steps',
      'step.card': 'Turn-by-turn and audio guidance',
      'floor.now': 'Now on {floor}',
      'floor.continues': 'Continues on {floor}',
      'floor.pills': 'Floors',
      'floor.pill_route': 'route continues here',
      'floor.pill_start': 'you are on this floor',
      'floor.pill_hazard': 'hazard active',
      'map.region': 'Floor plan, {floor}',
      'map.zoom_in': 'Zoom in',
      'map.zoom_out': 'Zoom out',
      'map.fit': 'Fit floor',
      'map.recentre': 'Recentre on You Are Here',
      'map.summary': '{floor} plan.',
      'map.summary_start': 'You are at {start}.',
      'map.summary_route': 'Route to {dest}, {d} metres.',
      'map.north': 'North',
      'map.cad_pending': 'CAD pending',
      'map.north_note': 'Plan north (sheet up) — site orientation pending',
      'map.scale': '{n} m',
      'place.route_here': 'Route here',
      'place.start_here': 'Start here',
      'place.room': 'Room {room}',
      'emergency.button': 'EMERGENCY EXIT',
      'emergency.banner': 'EMERGENCY — Do not use lifts · Follow the green route',
      'emergency.to': 'To {exit} · {d} m · about {t} min',
      'emergency.safe': 'I am safe — exit emergency mode',
      'emergency.stay': 'Stay in emergency mode',
      'emergency.leave_title': 'Leave emergency mode?',
      'emergency.leave_text': 'Leave emergency mode? Only do this when you are safe.',
      'emergency.leave_yes': 'I am safe, exit',
      'emergency.arrived': 'You are out. Go to {assembly}.',
      'emergency.at_exit': 'At Safe Exit · {assembly}',
      'emergency.where': 'Where are you? Choose your floor and the nearest landmark.',
      'emergency.computing': 'Finding the safest way out…',
      'incident.banner': 'Fire alert: {summary}. Evacuate now.',
      'incident.evacuate': 'Evacuate now',
      'shelter.refuge': 'Go to {refuge}',
      'shelter.in_place': 'Shelter in place',
      'shelter.reason.NO_ACCESSIBLE_EXIT': 'No step-free exit is reachable from here',
      'shelter.reason.ALL_EXITS_BLOCKED': 'All exits are blocked',
      'sos.title': 'Ask for rescue',
      'sos.send': 'Send SOS',
      'sos.sending': 'Sending SOS…',
      'sos.sent': 'Rescue team alerted',
      'sos.queued': 'Saved — will send automatically when you are back online',
      'sos.rate_limited': 'Too many SOS requests from this network. Call 112 now.',
      'sos.error': 'Could not send. Call 112 now.',
      'sos.update': 'Send update',
      'sos.update_prefix': 'Update to {reference}: ',
      'sos.details': 'Details for the rescue team',
      'sos.people': 'People with you',
      'sos.people_less': 'Fewer people',
      'sos.people_more': 'More people',
      'sos.message': 'Message (optional)',
      'sos.message_hint': '{n} of 280 characters',
      'sos.message_error': 'Use at most 280 characters. Shorten the message and try again.',
      'sos.reference': 'Reference',
      'sos.pending_ref': 'The reference will appear here',
      'sos.needs': 'Needs',
      'need.WHEELCHAIR': 'Wheelchair',
      'need.INJURY': 'Injury',
      'need.SMOKE_EXPOSURE': 'Smoke exposure',
      'need.MEDICAL': 'Medical',
      'need.OTHER': 'Other',
      'call.112': 'Call 112',
      'call.101': 'Fire 101',
      'call.108': 'Ambulance 108',
      'call.security': 'Campus Security',
      'offline.banner': 'Offline — showing last known hazards',
      'stale.banner': 'Live updates delayed — showing last known conditions',
      'qrage.banner': 'Your position was scanned {n} min ago. Scan a nearby plaque to update.',
      'sim.ribbon': 'SIMULATION — only you see this',
      'live.ribbon': 'LIVE CONTROL — changes affect everyone',
      'demo.badge': 'DEMO',
      'scan.title': 'Scan a location QR',
      'scan.hint': 'Point your camera at the QR plaque',
      'scan.manual': 'Enter code instead',
      'scan.reject': 'Not a BIET wayfinding QR code',
      'scan.cancel': 'Cancel',
      'scan.torch': 'Torch',
      'scan.denied': 'Camera access is off. You can type the code printed under the QR (for example G_ENTRANCE) or pick your location from the list.',
      'scan.code_label': 'Location code',
      'scan.use_code': 'Use this code',
      'scan.loading': 'Starting camera…',
      'scan.lib_error': 'Could not load a required library. Check the connection and try again.',
      'picker.title': 'Choose your location',
      'picker.floor': 'Floor',
      'voice.open': 'Voice assistant',
      'voice.title': 'Ask the assistant',
      'voice.listening': 'Listening…',
      'voice.type': 'Type instead',
      'voice.type_label': 'Type your question',
      'voice.ask': 'Ask',
      'voice.examples': 'Try one of these',
      'voice.understanding': 'Understanding…',
      'voice.tap_to_hear': 'Tap to hear',
      'voice.about': 'About voice',
      'voice.speak_again': 'Speak again',
      'voice.take_me': 'Take me there',
      'voice.show_route': 'Show route',
      'voice.close': 'Close voice assistant',
      'voice.mic': 'Start speaking',
      'voice.mic_stop': 'Stop listening',
      'voice.stt_lang': 'Listening language',
      'voice.facet.HIGHEST': 'Highest package',
      'voice.facet.AVERAGE': 'Average package',
      'voice.facet.CSE': 'CSE offers',
      'voice.facet.RECRUITERS': 'Recruiters',
      'voice.facet.CONTACT': 'Placement contact',
      'voice.facet.OVERVIEW': 'Placement overview',
      'voice.version': 'Knowledge base version {v}',
      'drawer.open': 'CCTV & Hazards',
      'drawer.staff': 'CCTV & Hazards (staff)',
      'drawer.title': 'CCTV & Hazards',
      'drawer.close': 'Close CCTV & Hazards',
      'drawer.webcam': 'Webcam AI people counter',
      'drawer.zones': 'Camera zones',
      'drawer.hazards': 'Hazards',
      'drawer.live': 'Live control (safety officers)',
      'drawer.reset': 'Reset simulation',
      'webcam.start': 'Start webcam AI',
      'webcam.stop': 'Stop',
      'webcam.zone': 'Camera zone',
      'webcam.saturation': 'Count that means 100% crowded',
      'webcam.privacy': 'Video is analysed on this device only. Nothing is uploaded.',
      'webcam.readout': 'People in view: {n} · smoothed {s} · {p}% ({level})',
      'webcam.loading': 'Loading AI model…',
      'webcam.starting': 'Starting camera…',
      'webcam.backend_webgl': 'AI backend: WebGL',
      'webcam.backend_cpu': 'AI backend: CPU (slower)',
      'webcam.chip': 'Webcam AI on · {feed} · {p}%',
      'webcam.err.lib': 'Could not load a required library. Check the connection and try again.',
      'webcam.err.model': 'Could not load the AI model. Check the connection and try again.',
      'webcam.err.NotAllowedError': 'Camera permission was denied. Allow the camera in your browser settings, then try again.',
      'webcam.err.NotFoundError': 'No camera was found on this device.',
      'webcam.err.NotReadableError': 'The camera is being used by another app. Close that app and try again.',
      'webcam.err.insecure': 'The camera needs a secure (https) connection.',
      'webcam.err.ended': 'The camera was disconnected. Webcam AI stopped.',
      'webcam.err.other': "Couldn't start the camera.",
      'webcam.err.live': 'Live update rejected ({code}). Counting continues on this device only.',
      'webcam.retry': 'Try again',
      'webcam.err.other': 'Couldn\'t start the camera.',
      'zone.value': '{p}%',
      'zone.valuetext': '{p} percent, {level} crowd',
      'zone.people': 'About {n} people',
      'zone.live_applies': 'Live value {p}% applies',
      'level.CLEAR': 'CLEAR',
      'level.MODERATE': 'MODERATE',
      'level.HEAVY': 'HEAVY',
      'level.word.CLEAR': 'clear',
      'level.word.MODERATE': 'moderate',
      'level.word.HEAVY': 'heavy',
      'source.SIMULATED': 'Simulated',
      'source.WEBCAM_AI': 'Webcam AI',
      'source.MANUAL': 'Manual',
      'source.CCTV_ANALYTICS': 'CCTV analytics',
      'source.updated': 'updated {age}',
      'hazard.edit': 'Edit hazards on map',
      'hazard.edit_banner': 'EDIT HAZARDS — tap a corridor, staircase, lift or exit to block or unblock it',
      'hazard.type': 'Hazard type',
      'hazard.SMOKE': 'Smoke',
      'hazard.FIRE': 'Fire',
      'hazard.BLOCKED': 'Blocked',
      'hazard.OUT_OF_SERVICE': 'Out of service',
      'hazard.OTHER': 'Other',
      'hazard.presets': 'One-tap hazards',
      'hazard.active': 'Blocked elements',
      'hazard.none': 'No blocked elements.',
      'hazard.remove': 'Unblock {name}',
      'hazard.clear_all': 'Clear all',
      'hazard.blocked_toast': 'Blocked {name}',
      'hazard.unblocked_toast': 'Unblocked {name}',
      'hazard.filter': 'Filter elements',
      'hazard.list': 'All blockable elements',
      'hazard.unpublished': '{n} unpublished changes',
      'hazard.publish': 'Publish to everyone',
      'hazard.discard': 'Discard',
      'hazard.keep': 'Keep editing',
      'hazard.publish_title': 'Publish hazard changes?',
      'hazard.publish_text': 'Publish {n} hazard changes? Every user of the navigator in this building will be rerouted, and smoke or fire hazards will show an evacuation banner.',
      'hazard.published': 'Published · state version {v}',
      'hazard.not_saved': 'Not saved — database unavailable. Hazards were NOT published.',
      'hazard.clear_title': 'Clear all live hazards?',
      'hazard.clear_text': 'This removes every hazard for every user of the navigator.',
      'hazard.flight_choose': 'Which flight?',
      'hazard.leave_title': 'You have unpublished changes',
      'hazard.leave_text': 'Publish them for everyone, discard them, or keep editing.',
      'element.edge': '{a} to {b}',
      'element.lift': 'Lift (all floors)',
      'admin.key': 'Admin key',
      'admin.show': 'Show key',
      'admin.hide': 'Hide key',
      'admin.verify': 'Verify',
      'admin.verified': 'Key verified. Live control is available.',
      'admin.invalid': 'That key is not valid. Check it and try again.',
      'admin.disabled': 'Live control is not configured on this server.',
      'admin.rate_limited': 'Too many attempts from this network. Wait and try again.',
      'admin.network': 'Could not reach the server. Check the connection and try again.',
      'admin.scope': 'Control scope',
      'admin.scope_sim': 'Simulation',
      'admin.scope_live': 'Live',
      'admin.queue': 'Rescue alerts',
      'admin.queue_empty': 'No open rescue alerts.',
      'admin.ack': 'Acknowledge',
      'admin.resolve': 'Resolve',
      'admin.cancel_alert': 'Cancel alert',
      'admin.confirm_resolve': 'Mark this alert as resolved?',
      'admin.confirm_cancel': 'Cancel this alert? Only do this if it was sent by mistake.',
      'admin.followup': 'Follow-up to {reference}',
      'admin.people': '{n} people',
      'admin.age': '{n} min ago',
      'admin.just_now': 'just now',
      'admin.slider_set': '{feed} set to {p}% for everyone',
      'admin.undo': 'Undo',
      'admin.refresh': 'Refresh',
      'common.cancel': 'Cancel',
      'common.close': 'Close',
      'common.confirm': 'Confirm',
      'common.undo': 'Undo',
      'common.dismiss': 'Dismiss',
      'common.loading': 'Loading…',
      'common.retry': 'Try again',
      'common.yes': 'Yes',
      'common.no': 'No',
      'common.network_error': 'Could not reach the server.',
      'plaques.title': 'Print floor QR plaques',
      'plaques.lead': 'One A4 plaque per QR anchor, ready to print and mount.',
      'plaques.floors': 'Floors to print',
      'plaques.all': 'Select all',
      'plaques.none': 'Select none',
      'plaques.base': 'Base URL',
      'plaques.base_hint': 'Every QR code opens the navigator on this address.',
      'plaques.base_error': 'Enter the site\'s full https:// address with nothing after the domain name (http:// is allowed only for localhost).',
      'plaques.index': 'Include installer index',
      'plaques.count': '{n} plaques selected',
      'plaques.print': 'Print plaques',
      'plaques.local_warning': 'These QR codes point to {host}, which phones on campus cannot reach. Set the Base URL to the public site before printing.',
      'plaques.confirm_title': 'Print plaques for {host}?',
      'plaques.confirm_text': 'Phones on campus cannot open {host}. Print anyway only for a test.',
      'plaques.confirm_yes': 'Print anyway',
      'plaques.preview': 'Preview',
      'plaques.loading': 'Loading the floor plans…',
      'plaques.lib_error': 'Could not load the QR code library. Check the connection and try again.',
      'plaques.back': '← Back to the start page',
      'chip.group': 'Quick destinations',
      'element.flight': '{name}, {a} to {b}',
      'hazard.title': '{type}: {name}',
      'live.graph': 'Map data {v}',
      'live.status': 'Live data · state {v}',
      'map.down': '{floor} via {via}',
      'map.down_aria': 'Down to {floor} via {via}',
      'map.up_via': '{floor} via {via}',
      'map.up_aria': 'Up to {floor} via {via}',
      'map.exit': 'EXIT',
      'map.exit_blocked': 'EXIT BLOCKED',
      'map.lift_out': 'LIFT OUT OF SERVICE',
      'map.refuge': 'WAIT POINT',
      'map.caption.pass': 'Administrative Block · {floor} — Stair/Lift Pass-Through (CAD Pending)',
      'map.caption.exits': 'Administrative Block · {floor} — Stair/Lift Exits (CAD Pending)',
      'map.caption.cad': 'Administrative Block · {floor} — CSE',
      'map.refuge_title': 'Designated Wait Point — Area of Rescue Assistance (pending Gate A4 sign-off)',
      'map.refuge_short': 'WAIT',
      'nav.brand': 'BIET · CSE Wayfinding',
      'nav.skip_panel': 'Skip to directions',
      'panel.label': 'Directions',
      'picker.anchors': 'QR plaque locations',
      'route.changed': 'Route changed: {reason}',
      'route.need_start': 'Where are you? Choose your start to see the route to {dest}.',
      'scan.ok': 'Location confirmed:',
      'search.clear': 'Clear search',
      'search.results': 'Search results',
      'sheet.cycle': 'Change panel size'
    },
    kn: {
      'lang.toggle': 'EN / ಕನ್ನಡ',
      'lang.label': 'ಭಾಷೆ',
      'lang.en': 'EN',
      'lang.kn': 'ಕನ್ನಡ',
      'brand.name': 'ಬಿಐಇಟಿ ದಾವಣಗೆರೆ',
      'brand.dept': 'ಸಿಎಸ್‌ಇ ವಿಭಾಗ',
      'brand.short': 'ಬಿಐಇಟಿ · ಸಿಎಸ್‌ಇ',
      'brand.app': 'ಸಿಎಸ್‌ಇ ದಾರಿ ತೋರಿಸುವಿಕೆ',
      'nav.overview': 'ಪರಿಚಯ',
      'nav.floors': 'ಮಹಡಿಗಳು',
      'nav.safety': 'ಸುರಕ್ಷತೆ',
      'nav.about': 'ಮಾಹಿತಿ',
      'nav.skip': 'ಮುಖ್ಯ ವಿಷಯಕ್ಕೆ ಹೋಗಿ',
      'cta.plaques': 'ಮಹಡಿ QR ಫಲಕಗಳನ್ನು ಮುದ್ರಿಸಿ',
      'cta.navigator': 'ನ್ಯಾವಿಗೇಟರ್ ತೆರೆಯಿರಿ →',
      'cta.navigator_short': 'ನ್ಯಾವಿಗೇಟರ್ →',
      'hero.subtitle': 'Directions in English too — scan a QR plaque or just ask.',
      'hero.line1': 'ಯಾವುದೇ ಕೊಠಡಿಯನ್ನು ಹುಡುಕಿ.',
      'hero.line2': 'ಸುರಕ್ಷಿತ ನಿರ್ಗಮನವನ್ನು ತಲುಪಿ.',
      'hero.lead': 'QR ಫಲಕವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ, ನೀವು ಎಲ್ಲಿದ್ದೀರಿ ಎಂದು ನಿಖರವಾಗಿ ನೋಡಿ, ನಂತರ ಇಂಗ್ಲಿಷ್ ಅಥವಾ ಕನ್ನಡದಲ್ಲಿ ಸ್ಪಷ್ಟ ದಿಕ್ಕುಗಳನ್ನು ಅನುಸರಿಸಿ: ಬೇಕಾದಾಗ ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ, ಜನದಟ್ಟಣೆ ಮತ್ತು ಅಪಾಯಗಳನ್ನು ತಪ್ಪಿಸುವ ಮಾರ್ಗ.',
      'hero.facts': '{qr} QR ಫಲಕಗಳು · {floors} ಮಹಡಿಗಳು · ಪ್ರತಿ ಮಹಡಿಗೂ ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ',
      'hero.pause': 'ಹಿನ್ನೆಲೆ ವೀಡಿಯೊ ನಿಲ್ಲಿಸಿ',
      'hero.play': 'ಹಿನ್ನೆಲೆ ವೀಡಿಯೊ ಪ್ಲೇ ಮಾಡಿ',
      'qs.label': 'ನೀವು ಎಲ್ಲಿದ್ದೀರಿ?',
      'qs.loading': 'ಸ್ಥಳಗಳನ್ನು ತೆರೆಯಲಾಗುತ್ತಿದೆ…',
      'qs.launch': 'ನಕ್ಷೆ ತೆರೆಯಿರಿ →',
      'pill.voice': 'ಧ್ವನಿ ಸಹಾಯಕ',
      'pill.qr': 'ಪ್ರವೇಶ ದ್ವಾರದ QR ಪ್ರಯತ್ನಿಸಿ',
      'pill.emergency': 'ತುರ್ತು ನಿರ್ಗಮನ ಪ್ರಾತ್ಯಕ್ಷಿಕೆ',
      'preview.overline': 'ನೇರ ಮುನ್ನೋಟ',
      'preview.title': 'ನೆಲ ಮಹಡಿ ಪ್ರವೇಶದಿಂದ ಮಾರ್ಗಗಳು',
      'preview.route': '{d} ಮೀ · ಸುಮಾರು {min} ನಿಮಿಷ · {via} ಮೂಲಕ',
      'preview.route_flat': '{d} ಮೀ · ಸುಮಾರು {min} ನಿಮಿಷ',
      'preview.aria': '{start} ರಿಂದ {dest} ಗೆ ಮಾರ್ಗ: {d} ಮೀಟರ್, {via} ಮೂಲಕ',
      'preview.aria_flat': '{start} ರಿಂದ {dest} ಗೆ ಮಾರ್ಗ: {d} ಮೀಟರ್',
      'preview.chips': 'ಮಾದರಿ ಗಮ್ಯಸ್ಥಾನಗಳು',
      'preview.badges': 'ಮುಖ್ಯಾಂಶಗಳು',
      'preview.anchors': '{n} QR ಆಂಕರ್‌ಗಳು',
      'preview.evac': 'ಮೆಟ್ಟಿಲು-ರಹಿತ ಮತ್ತು ≤ 2 ಸೆ ತೆರವು',
      'preview.voice': 'EN / ಕನ್ನಡ ಧ್ವನಿ AI',
      'preview.unavailable': 'ನೇರ ಮುನ್ನೋಟ ಲಭ್ಯವಿಲ್ಲ. ಒಮ್ಮೆ ತೆರೆದ ನಂತರ ನ್ಯಾವಿಗೇಟರ್ ಆಫ್‌ಲೈನ್‌ನಲ್ಲೂ ಕೆಲಸ ಮಾಡುತ್ತದೆ.',
      'dest.a245': 'ತರಗತಿ ಕೊಠಡಿ',
      'dest.hod': 'ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರು',
      'dest.aryabhata': 'ಆರ್ಯಭಟ ಸೆಮಿನಾರ್ ಸಭಾಂಗಣ',
      'dest.drawing': 'ಡ್ರಾಯಿಂಗ್ ಹಾಲ್',
      'land.brand': 'ಬಿಐಇಟಿ · ಸಿಎಸ್‌ಇ',
      'land.brand_sub': 'ಮಾರ್ಗದರ್ಶನ',
      'land.open_map': 'ನಕ್ಷೆ ತೆರೆಯಿರಿ →',
      'land.title': 'ಸಿಎಸ್‌ಇ ಮಹಡಿಯಲ್ಲಿ ಯಾವುದೇ ಕೊಠಡಿಯನ್ನು ಹುಡುಕಿ.',
      'land.lead': 'ಆಡಳಿತ ಕಟ್ಟಡದ ಎರಡನೇ ಮಹಡಿಯ ತರಗತಿ, ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ ಅಥವಾ ಸಭಾಂಗಣವನ್ನು ಹುಡುಕಿ, ಹಂತ ಹಂತದ ದಿಕ್ಕುಗಳನ್ನು ಪಡೆಯಿರಿ — ಅಥವಾ ಸುರಕ್ಷಿತ ನಿರ್ಗಮನ ಮಾರ್ಗವನ್ನು.',
      'land.search_label': 'ಕೊಠಡಿ, ಕಚೇರಿ ಅಥವಾ ಸಭಾಂಗಣವನ್ನು ಹುಡುಕಿ',
      'land.search_placeholder': '“A245”, “HoD” ಅಥವಾ “ಆರ್ಯಭಟ” ಪ್ರಯತ್ನಿಸಿ',
      'land.results': 'ಹೊಂದುವ ಕೊಠಡಿಗಳು',
      'land.no_match': 'ಹೊಂದುವ ಕೊಠಡಿ ಇಲ್ಲ. ಕೊಠಡಿ ಸಂಖ್ಯೆ ಪ್ರಯತ್ನಿಸಿ.',
      'land.emergency': 'ತುರ್ತು ಪರಿಸ್ಥಿತಿ? ಹತ್ತಿರದ ನಿರ್ಗಮನ ಹುಡುಕಿ',
      'land.rooms': 'ಈ ಮಹಡಿಯ ಕೊಠಡಿಗಳು',
      'land.no_rooms': 'ಈ ಮಹಡಿಯಲ್ಲಿ ಇನ್ನೂ ಯಾವುದೇ ಕೊಠಡಿಗಳನ್ನು ನಕ್ಷೆ ಮಾಡಿಲ್ಲ — ಮೆಟ್ಟಿಲುಗಳು ಮತ್ತು ಲಿಫ್ಟ್ ಮಾತ್ರ.',
      'land.from_entrance': 'ನೆಲ ಮಹಡಿ ಪ್ರವೇಶದಿಂದ ನಡಿಗೆಯ ದೂರ',
      'land.why': 'ಪ್ರತಿ ಸಂದರ್ಶಕರಿಗಾಗಿ',
      'land.f1.title': 'ಬೇಕಾದಾಗ ಮೆಟ್ಟಿಲು-ರಹಿತ',
      'land.f1.body': 'ಮೆಟ್ಟಿಲು-ರಹಿತ ಆಯ್ಕೆ ಮಾಡಿದರೆ ಮಾರ್ಗ ಲಿಫ್ಟ್ ಬಳಸುತ್ತದೆ, ಮೆಟ್ಟಿಲು ಬಳಸುವುದಿಲ್ಲ — ಯಾವ ಕೊಠಡಿಗಳು ಮೆಟ್ಟಿಲುಗಳ ಹಿಂದೆ ಇವೆ ಎಂದೂ ತಿಳಿಸುತ್ತದೆ.',
      'land.f2.title': 'ಇಂಗ್ಲಿಷ್ ಅಥವಾ ಕನ್ನಡದಲ್ಲಿ ಕೇಳಿ',
      'land.f2.body': '“A245 ಎಲ್ಲಿದೆ?” ಅಥವಾ “ಸ್ಟಾಫ್ ರೂಮ್ ಎಲ್ಲಿದೆ?” ಎಂದು ಕೇಳಿ, ದಾರಿಯನ್ನು ಧ್ವನಿಯಲ್ಲಿ ಕೇಳಿ.',
      'land.f3.title': 'ಸುರಕ್ಷಿತ ನಿರ್ಗಮನ ಮಾರ್ಗ',
      'land.f3.body': 'ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ ನಕ್ಷೆ ಹೊಗೆ ಮತ್ತು ಮುಚ್ಚಿದ ಕಾರಿಡಾರ್‌ಗಳನ್ನು ತಪ್ಪಿಸಿ ಕೆಳಗೆ ಮತ್ತು ಹೊರಗೆ ಕರೆದೊಯ್ಯುತ್ತದೆ — ಆಫ್‌ಲೈನ್‌ನಲ್ಲೂ.',
      'land.links': 'ಸಂಚಾರ',
      'land.emergency_link': 'ತುರ್ತು ನಿರ್ಗಮನ',
      'land.staff': 'ಸಿಬ್ಬಂದಿ: ಸ್ಥಳ ಫಲಕಗಳನ್ನು ಮುದ್ರಿಸಿ',
      'explore.title': 'ಆಡಳಿತ ಕಟ್ಟಡವನ್ನು ನೋಡಿ',
      'explore.lead': 'ಎರಡನೇ ಮಹಡಿಯನ್ನು ಅಧಿಕೃತ CAD ನಕ್ಷೆಯಿಂದ (Adm-2Flr) ಬರೆಯಲಾಗಿದೆ. ನೆಲ ಮತ್ತು ಮೊದಲ ಮಹಡಿಗಳಲ್ಲಿ ಅವುಗಳ CAD ಬರುವವರೆಗೆ ಮೆಟ್ಟಿಲುಗಳು ಮತ್ತು ಲಿಫ್ಟ್ ಮಾತ್ರ ಕಾಣುತ್ತವೆ.',
      'explore.tabs': 'ಆಡಳಿತ ಕಟ್ಟಡದ ಮಹಡಿಗಳು',
      'explore.open': 'ಈ ಮಹಡಿಯನ್ನು ತೆರೆಯಿರಿ →',
      'explore.routes': '{start} ರಿಂದ ಮಾರ್ಗಗಳು',
      'explore.legend': 'ಈ ಮಹಡಿಯಲ್ಲಿ',
      'legend.classrooms': 'ತರಗತಿಗಳು ಮತ್ತು ಸಭಾಂಗಣಗಳು',
      'legend.offices': 'ಕಚೇರಿಗಳು ಮತ್ತು ಗ್ರಂಥಾಲಯ',
      'legend.washrooms': 'ಶೌಚಾಲಯಗಳು',
      'legend.stairs': 'ಮೆಟ್ಟಿಲುಗಳು',
      'legend.lift': 'ಲಿಫ್ಟ್',
      'legend.ramp': 'ಇಳಿಜಾರು',
      'legend.refuge': 'ಆಶ್ರಯ ಪ್ರದೇಶ',
      'legend.exits': 'ನಿರ್ಗಮನಗಳು',
      'features.overline': 'ವೈಶಿಷ್ಟ್ಯಗಳು',
      'features.title': 'ಮೊದಲ ಭೇಟಿಗೂ ತುರ್ತು ಸಂದರ್ಭಕ್ಕೂ ಸಿದ್ಧ',
      'footer.institution': 'ಬಾಪೂಜಿ ಇಂಜಿನಿಯರಿಂಗ್ ಮತ್ತು ತಂತ್ರಜ್ಞಾನ ಸಂಸ್ಥೆ (ಬಿಐಇಟಿ), ದಾವಣಗೆರೆ · ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್ ವಿಭಾಗ',
      'footer.project': 'ಸ್ಮಾರ್ಟ್ ಒಳಾಂಗಣ ದಾರಿ ತೋರಿಸುವಿಕೆ ಮತ್ತು ಸುರಕ್ಷಿತ ತುರ್ತು ಮಾರ್ಗ ಯೋಜನೆ',
      'footer.address': 'ಬಿಐಇಟಿ, ದಾವಣಗೆರೆ, ಕರ್ನಾಟಕ',
      'footer.links': 'ಪುಟಗಳು',
      'footer.status': 'ವ್ಯವಸ್ಥೆಯ ಸ್ಥಿತಿ',
      'footer.emergency': 'ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ',
      'footer.reference': 'ಎರಡನೇ ಮಹಡಿ CAD ನಕ್ಷೆ Adm-2Flr.pdf ನಿಂದ; ನೆಲ ಮತ್ತು ಮೊದಲ ಮಹಡಿಯ CAD, ಪೂರ್ವ ವಿಭಾಗದ ಕೊಠಡಿ ಸಂಖ್ಯೆಗಳು ಮತ್ತು ಸುರಕ್ಷತಾ ಅನುಮೋದನೆಗಳು ಪರಿಶೀಲನೆಗೆ ಬಾಕಿ ಇವೆ.',
      'footer.staff': 'ನಿಜವಾದ ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ ಸಿಬ್ಬಂದಿಯ ಸೂಚನೆ ಮತ್ತು ಫಲಕಗಳನ್ನು ಅನುಸರಿಸಿ.',
      'footer.fonts': 'Public Sans ಮತ್ತು Noto Sans Kannada, SIL Open Font License 1.1',
      'footer.version': 'ಆವೃತ್ತಿ {v}',
      'status.online': 'ಆನ್‌ಲೈನ್',
      'status.degraded': 'ಸೀಮಿತ — JSON ಮೋಡ್',
      'status.degraded_db': 'ಸೀಮಿತ — ಡೇಟಾಬೇಸ್ ಸಂಪರ್ಕವಿಲ್ಲ',
      'status.offline': 'ಆಫ್‌ಲೈನ್',
      'status.mysql': 'MySQL',
      'status.json': 'JSON ಪರ್ಯಾಯ',
      'status.graph': 'ನಕ್ಷೆ ಆವೃತ್ತಿ',
      'status.app': 'ಆ್ಯಪ್ ಆವೃತ್ತಿ',
      'status.data': 'ದತ್ತಾಂಶ ಮೋಡ್',
      'status.checking': 'ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…',
      'floor.G': 'ನೆಲ ಮಹಡಿ',
      'floor.short': '{f}',
      'search.label': 'ಗಮ್ಯಸ್ಥಾನ ಹುಡುಕಿ',
      'search.placeholder': 'ಎಲ್ಲಿಗೆ ಹೋಗಬೇಕು?',
      'search.empty': '"{q}" ಗೆ ಹೊಂದಾಣಿಕೆ ಇಲ್ಲ. A245 ರಂತಹ ಕೊಠಡಿ ಸಂಖ್ಯೆ ಅಥವಾ ಆರ್ಯಭಟ ರಂತಹ ಹೆಸರನ್ನು ಪ್ರಯತ್ನಿಸಿ.',
      'search.option_room': 'ಕೊಠಡಿ {room}',
      'search.away': '{d} ಮೀ ದೂರ',
      'chip.washroom': 'ಶೌಚಾಲಯ',
      'chip.lift': 'ಲಿಫ್ಟ್',
      'chip.office': 'ವಿಭಾಗ ಕಚೇರಿ',
      'chip.exit': 'ಹತ್ತಿರದ ನಿರ್ಗಮನ',
      'chip.exit_short': 'ನಿರ್ಗಮನ',
      'chip.office_short': 'ಮುಖ್ಯಸ್ಥರು',
      'start.qr': 'ನೀವು ಇಲ್ಲಿದ್ದೀರಿ (QR ದೃಢೀಕೃತ)',
      'start.scanned_now': 'ಈಗಷ್ಟೇ ಸ್ಕ್ಯಾನ್ ಮಾಡಲಾಗಿದೆ',
      'start.aged': '{n} ನಿಮಿಷಗಳ ಹಿಂದೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಲಾಗಿದೆ',
      'start.aged_hint': 'ನವೀಕರಿಸಲು ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ',
      'start.manual': 'ಕೈಯಾರೆ ಆಯ್ಕೆಮಾಡಲಾಗಿದೆ',
      'start.label': 'ಪ್ರಾರಂಭ: {name}',
      'start.none': 'ನೀವು ಎಲ್ಲಿದ್ದೀರಿ?',
      'start.scan': 'QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ',
      'start.map': 'ನಕ್ಷೆಯಲ್ಲಿ ಆರಿಸಿ',
      'start.pick': 'ಪಟ್ಟಿಯಿಂದ ಆರಿಸಿ',
      'start.tap_banner': 'ನಕ್ಷೆಯಲ್ಲಿ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಒತ್ತಿ',
      'start.change': 'ಪ್ರಾರಂಭ ಬದಲಿಸಿ',
      'start.badge': 'QR ದೃಢೀಕೃತ · ಈಗಷ್ಟೇ',
      'start.unknown': 'ಆ ಸ್ಥಳದ ಕೋಡ್ ಗುರುತಿಸಲಾಗಿಲ್ಲ',
      'start.chip': 'ಪ್ರಾರಂಭ',
      'refuge.title': 'ನೀವು {name} ಒಳಗೆ ಇದ್ದೀರಿ',
      'refuge.text': 'ನಿಮಗೆ ಮೆಟ್ಟಿಲು ಬಳಸಲು ಸಾಧ್ಯವಾಗದಿದ್ದರೆ ಇಲ್ಲೇ ಇರಿ. ನೀವು ಎಲ್ಲಿದ್ದೀರಿ ಎಂದು ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲು SOS ಕಳುಹಿಸಿ.',
      'profile.label': 'ಮಾರ್ಗದ ಪ್ರಕಾರ',
      'profile.standard': 'ಸಾಮಾನ್ಯ',
      'profile.accessible': 'ಮೆಟ್ಟಿಲು-ರಹಿತ',
      'crowd.avoid': 'ಜನದಟ್ಟಣೆ ತಪ್ಪಿಸಿ',
      'route.to': '{name} ಕಡೆಗೆ',
      'route.meta': '{d} ಮೀ · {t} ನಿಮಿಷ · {via} ಮೂಲಕ',
      'route.meta_short': '{d} ಮೀ · {t} ನಿಮಿಷ',
      'route.stepfree': 'ಮೆಟ್ಟಿಲು-ರಹಿತ',
      'route.avoiding': '{zone} ನಲ್ಲಿ ಜನದಟ್ಟಣೆ ತಪ್ಪಿಸಲಾಗುತ್ತಿದೆ',
      'route.crowded': 'ಮಾರ್ಗದಲ್ಲಿ ಜನದಟ್ಟಣೆ',
      'route.local': 'ಸಾಧನದಲ್ಲೇ ಲೆಕ್ಕಹಾಕಲಾಗಿದೆ',
      'route.start': 'ಪ್ರಾರಂಭಿಸಿ',
      'route.steps': 'ಹಂತಗಳು',
      'route.audio': 'ಧ್ವನಿ',
      'route.clear': 'ಮಾರ್ಗ ತೆಗೆದುಹಾಕಿ',
      'route.computing': 'ಉತ್ತಮ ಮಾರ್ಗ ಹುಡುಕಲಾಗುತ್ತಿದೆ…',
      'route.rerouted': 'ಮಾರ್ಗ ಬದಲಾಗಿದೆ: {reason}. {via} ಮೂಲಕ, {d} ಮೀ',
      'route.announce': '{name} ಕಡೆಗೆ ಮಾರ್ಗ: {d} ಮೀಟರ್, ಸುಮಾರು {t} ನಿಮಿಷ, {via} ಮೂಲಕ. {n} ಹಂತಗಳು. ಮೊದಲು: {first}',
      'route.none_title': 'ಈಗ ಮಾರ್ಗ ಇಲ್ಲ',
      'reason.blocked': '{element} ಮುಚ್ಚಲಾಗಿದೆ',
      'reason.crowd': '{zone} ನಲ್ಲಿ ಜನದಟ್ಟಣೆ',
      'reason.faster': 'ವೇಗದ ಮಾರ್ಗ ಲಭ್ಯವಿದೆ',
      'reason.status': 'ಪರಿಸ್ಥಿತಿ ಬದಲಾಗಿದೆ',
      'step.of': 'ಹಂತ {n}/{total} · {d}',
      'step.then': 'ನಂತರ: {text}',
      'step.prev': 'ಹಿಂದಿನ ಹಂತ',
      'step.next': 'ಮುಂದಿನ ಹಂತ',
      'step.speak': 'ಹೇಳಿ',
      'step.list': 'ಹಂತ ಹಂತದ ದಿಕ್ಕುಗಳು',
      'step.card': 'ಹಂತ ಹಂತದ ದಿಕ್ಕು ಮತ್ತು ಧ್ವನಿ ಮಾರ್ಗದರ್ಶನ',
      'floor.now': 'ಈಗ {floor}',
      'floor.continues': '{floor} ನಲ್ಲಿ ಮುಂದುವರಿಯುತ್ತದೆ',
      'floor.pills': 'ಮಹಡಿಗಳು',
      'floor.pill_route': 'ಮಾರ್ಗ ಇಲ್ಲಿ ಮುಂದುವರಿಯುತ್ತದೆ',
      'floor.pill_start': 'ನೀವು ಈ ಮಹಡಿಯಲ್ಲಿದ್ದೀರಿ',
      'floor.pill_hazard': 'ಅಪಾಯ ಸಕ್ರಿಯವಾಗಿದೆ',
      'map.region': 'ಮಹಡಿ ನಕ್ಷೆ, {floor}',
      'map.zoom_in': 'ಹಿಗ್ಗಿಸಿ',
      'map.zoom_out': 'ಕುಗ್ಗಿಸಿ',
      'map.fit': 'ಪೂರ್ಣ ಮಹಡಿ ತೋರಿಸಿ',
      'map.recentre': 'ನೀವು ಇರುವ ಸ್ಥಳಕ್ಕೆ ಮರಳಿ',
      'map.summary': '{floor} ನಕ್ಷೆ.',
      'map.summary_start': 'ನೀವು {start} ಬಳಿ ಇದ್ದೀರಿ.',
      'map.summary_route': '{dest} ಕಡೆಗೆ ಮಾರ್ಗ, {d} ಮೀಟರ್.',
      'map.north': 'ಉತ್ತರ',
      'map.cad_pending': 'CAD ಬಾಕಿ',
      'map.north_note': 'ನಕ್ಷೆಯ ಉತ್ತರ (ಹಾಳೆಯ ಮೇಲ್ಭಾಗ) — ಸ್ಥಳದ ದಿಕ್ಕು ಪರಿಶೀಲನೆಗೆ ಬಾಕಿ',
      'map.scale': '{n} ಮೀ',
      'place.route_here': 'ಇಲ್ಲಿಗೆ ಮಾರ್ಗ',
      'place.start_here': 'ಇಲ್ಲಿಂದ ಪ್ರಾರಂಭಿಸಿ',
      'place.room': 'ಕೊಠಡಿ {room}',
      'emergency.button': 'ತುರ್ತು ನಿರ್ಗಮನ',
      'emergency.banner': 'ತುರ್ತು — ಲಿಫ್ಟ್ ಬಳಸಬೇಡಿ · ಹಸಿರು ಮಾರ್ಗವನ್ನು ಅನುಸರಿಸಿ',
      'emergency.to': '{exit} ಕಡೆಗೆ · {d} ಮೀ · ಸುಮಾರು {t} ನಿಮಿಷ',
      'emergency.safe': 'ನಾನು ಸುರಕ್ಷಿತವಾಗಿದ್ದೇನೆ — ತುರ್ತು ಮೋಡ್‌ನಿಂದ ಹೊರಬನ್ನಿ',
      'emergency.stay': 'ತುರ್ತು ಮೋಡ್‌ನಲ್ಲೇ ಇರಿ',
      'emergency.leave_title': 'ತುರ್ತು ಮೋಡ್‌ನಿಂದ ಹೊರಬರಬೇಕೆ?',
      'emergency.leave_text': 'ತುರ್ತು ಮೋಡ್‌ನಿಂದ ಹೊರಬರಬೇಕೆ? ನೀವು ಸುರಕ್ಷಿತವಾಗಿದ್ದಾಗ ಮಾತ್ರ ಹೀಗೆ ಮಾಡಿ.',
      'emergency.leave_yes': 'ನಾನು ಸುರಕ್ಷಿತ, ಹೊರಬನ್ನಿ',
      'emergency.arrived': 'ನೀವು ಹೊರಗೆ ಬಂದಿದ್ದೀರಿ. {assembly} ಗೆ ಹೋಗಿ.',
      'emergency.at_exit': 'ಸುರಕ್ಷಿತ ನಿರ್ಗಮನದಲ್ಲಿ · {assembly}',
      'emergency.where': 'ನೀವು ಎಲ್ಲಿದ್ದೀರಿ? ನಿಮ್ಮ ಮಹಡಿ ಮತ್ತು ಹತ್ತಿರದ ಗುರುತನ್ನು ಆರಿಸಿ.',
      'emergency.computing': 'ಸುರಕ್ಷಿತ ಹೊರದಾರಿ ಹುಡುಕಲಾಗುತ್ತಿದೆ…',
      'incident.banner': 'ಅಗ್ನಿ ಎಚ್ಚರಿಕೆ: {summary}. ಈಗಲೇ ಕಟ್ಟಡದಿಂದ ಹೊರಬನ್ನಿ.',
      'incident.evacuate': 'ಈಗಲೇ ಕಟ್ಟಡದಿಂದ ಹೊರಬನ್ನಿ',
      'shelter.refuge': '{refuge} ಕಡೆಗೆ ಹೋಗಿ',
      'shelter.in_place': 'ಇರುವ ಸ್ಥಳದಲ್ಲೇ ಸುರಕ್ಷಿತವಾಗಿರಿ',
      'shelter.reason.NO_ACCESSIBLE_EXIT': 'ಇಲ್ಲಿಂದ ಮೆಟ್ಟಿಲು-ರಹಿತ ನಿರ್ಗಮನ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ',
      'shelter.reason.ALL_EXITS_BLOCKED': 'ಎಲ್ಲಾ ನಿರ್ಗಮನಗಳು ಮುಚ್ಚಿವೆ',
      'sos.title': 'ರಕ್ಷಣೆಗಾಗಿ ಕೇಳಿ',
      'sos.send': 'SOS ಕಳುಹಿಸಿ',
      'sos.sending': 'SOS ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ…',
      'sos.sent': 'ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ',
      'sos.queued': 'ಉಳಿಸಲಾಗಿದೆ — ಸಂಪರ್ಕ ಮರಳಿದಾಗ ತಾನಾಗಿಯೇ ಕಳುಹಿಸಲಾಗುತ್ತದೆ',
      'sos.rate_limited': 'ಈ ನೆಟ್‌ವರ್ಕ್‌ನಿಂದ ತುಂಬಾ SOS ವಿನಂತಿಗಳು ಬಂದಿವೆ. ಈಗಲೇ 112 ಗೆ ಕರೆ ಮಾಡಿ.',
      'sos.error': 'ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಈಗಲೇ 112 ಗೆ ಕರೆ ಮಾಡಿ.',
      'sos.update': 'ಹೊಸ ಮಾಹಿತಿ ಕಳುಹಿಸಿ',
      'sos.update_prefix': '{reference} ಗೆ ಹೊಸ ಮಾಹಿತಿ: ',
      'sos.details': 'ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ವಿವರಗಳು',
      'sos.people': 'ನಿಮ್ಮೊಂದಿಗೆ ಇರುವವರು',
      'sos.people_less': 'ಕಡಿಮೆ ಜನ',
      'sos.people_more': 'ಹೆಚ್ಚು ಜನ',
      'sos.message': 'ಸಂದೇಶ (ಐಚ್ಛಿಕ)',
      'sos.message_hint': '280 ರಲ್ಲಿ {n} ಅಕ್ಷರಗಳು',
      'sos.message_error': 'ಗರಿಷ್ಠ 280 ಅಕ್ಷರಗಳನ್ನು ಬಳಸಿ. ಸಂದೇಶವನ್ನು ಚಿಕ್ಕದು ಮಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'sos.reference': 'ಉಲ್ಲೇಖ',
      'sos.pending_ref': 'ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ',
      'sos.needs': 'ಅಗತ್ಯಗಳು',
      'need.WHEELCHAIR': 'ಗಾಲಿ ಕುರ್ಚಿ',
      'need.INJURY': 'ಗಾಯ',
      'need.SMOKE_EXPOSURE': 'ಹೊಗೆ ಸೇವನೆ',
      'need.MEDICAL': 'ವೈದ್ಯಕೀಯ',
      'need.OTHER': 'ಇತರೆ',
      'call.112': '112 ಗೆ ಕರೆ ಮಾಡಿ',
      'call.101': 'ಅಗ್ನಿಶಾಮಕ 101',
      'call.108': 'ಆಂಬ್ಯುಲೆನ್ಸ್ 108',
      'call.security': 'ಕ್ಯಾಂಪಸ್ ಭದ್ರತೆ',
      'offline.banner': 'ಆಫ್‌ಲೈನ್ — ಕೊನೆಯದಾಗಿ ತಿಳಿದ ಅಪಾಯಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ',
      'stale.banner': 'ಲೈವ್ ಮಾಹಿತಿ ತಡವಾಗಿದೆ — ಕೊನೆಯದಾಗಿ ತಿಳಿದ ಪರಿಸ್ಥಿತಿ ತೋರಿಸಲಾಗುತ್ತಿದೆ',
      'qrage.banner': 'ನಿಮ್ಮ ಸ್ಥಳವನ್ನು {n} ನಿಮಿಷಗಳ ಹಿಂದೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಲಾಗಿದೆ. ನವೀಕರಿಸಲು ಹತ್ತಿರದ ಫಲಕವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.',
      'sim.ribbon': 'ಅನುಕರಣೆ — ಇದು ನಿಮಗೆ ಮಾತ್ರ ಕಾಣುತ್ತದೆ',
      'live.ribbon': 'ನೇರ ನಿಯಂತ್ರಣ — ಬದಲಾವಣೆಗಳು ಎಲ್ಲರಿಗೂ ಅನ್ವಯಿಸುತ್ತವೆ',
      'demo.badge': 'ಪ್ರಾತ್ಯಕ್ಷಿಕೆ',
      'scan.title': 'ಸ್ಥಳದ QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ',
      'scan.hint': 'ಕ್ಯಾಮೆರಾವನ್ನು QR ಫಲಕದ ಕಡೆಗೆ ಹಿಡಿಯಿರಿ',
      'scan.manual': 'ಬದಲಿಗೆ ಕೋಡ್ ನಮೂದಿಸಿ',
      'scan.reject': 'ಇದು BIET ದಾರಿ ತೋರಿಸುವ QR ಕೋಡ್ ಅಲ್ಲ',
      'scan.cancel': 'ರದ್ದುಮಾಡಿ',
      'scan.torch': 'ಟಾರ್ಚ್',
      'scan.denied': 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ಇಲ್ಲ. QR ಕೆಳಗೆ ಮುದ್ರಿಸಿರುವ ಕೋಡ್ ಅನ್ನು ಟೈಪ್ ಮಾಡಬಹುದು (ಉದಾಹರಣೆಗೆ G_ENTRANCE), ಅಥವಾ ಪಟ್ಟಿಯಿಂದ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆರಿಸಬಹುದು.',
      'scan.code_label': 'ಸ್ಥಳದ ಕೋಡ್',
      'scan.use_code': 'ಈ ಕೋಡ್ ಬಳಸಿ',
      'scan.loading': 'ಕ್ಯಾಮೆರಾ ಪ್ರಾರಂಭಿಸಲಾಗುತ್ತಿದೆ…',
      'scan.lib_error': 'ಅಗತ್ಯ ಲೈಬ್ರರಿ ತೆರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'picker.title': 'ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆರಿಸಿ',
      'picker.floor': 'ಮಹಡಿ',
      'voice.open': 'ಧ್ವನಿ ಸಹಾಯಕ',
      'voice.title': 'ಸಹಾಯಕನನ್ನು ಕೇಳಿ',
      'voice.listening': 'ಕೇಳುತ್ತಿದೆ…',
      'voice.type': 'ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಿ',
      'voice.type_label': 'ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ',
      'voice.ask': 'ಕೇಳಿ',
      'voice.examples': 'ಇವುಗಳಲ್ಲಿ ಒಂದನ್ನು ಪ್ರಯತ್ನಿಸಿ',
      'voice.understanding': 'ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲಾಗುತ್ತಿದೆ…',
      'voice.tap_to_hear': 'ಕೇಳಲು ಒತ್ತಿ',
      'voice.about': 'ಧ್ವನಿ ಬಗ್ಗೆ',
      'voice.speak_again': 'ಮತ್ತೆ ಹೇಳಿ',
      'voice.take_me': 'ಅಲ್ಲಿಗೆ ಕರೆದೊಯ್ಯಿರಿ',
      'voice.show_route': 'ಮಾರ್ಗ ತೋರಿಸಿ',
      'voice.close': 'ಧ್ವನಿ ಸಹಾಯಕ ಮುಚ್ಚಿ',
      'voice.mic': 'ಮಾತನಾಡಲು ಪ್ರಾರಂಭಿಸಿ',
      'voice.mic_stop': 'ಕೇಳುವುದನ್ನು ನಿಲ್ಲಿಸಿ',
      'voice.stt_lang': 'ಕೇಳುವ ಭಾಷೆ',
      'voice.facet.HIGHEST': 'ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್',
      'voice.facet.AVERAGE': 'ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್',
      'voice.facet.CSE': 'ಸಿಎಸ್‌ಇ ಆಫರ್‌ಗಳು',
      'voice.facet.RECRUITERS': 'ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು',
      'voice.facet.CONTACT': 'ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಸಂಪರ್ಕ',
      'voice.facet.OVERVIEW': 'ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಸಾರಾಂಶ',
      'voice.version': 'ಮಾಹಿತಿ ಆವೃತ್ತಿ {v}',
      'drawer.open': 'CCTV ಮತ್ತು ಅಪಾಯಗಳು',
      'drawer.staff': 'CCTV ಮತ್ತು ಅಪಾಯಗಳು (ಸಿಬ್ಬಂದಿ)',
      'drawer.title': 'CCTV ಮತ್ತು ಅಪಾಯಗಳು',
      'drawer.close': 'CCTV ಮತ್ತು ಅಪಾಯಗಳು ಮುಚ್ಚಿ',
      'drawer.webcam': 'ವೆಬ್‌ಕ್ಯಾಮ್ AI ಜನರ ಎಣಿಕೆ',
      'drawer.zones': 'ಕ್ಯಾಮೆರಾ ವಲಯಗಳು',
      'drawer.hazards': 'ಅಪಾಯಗಳು',
      'drawer.live': 'ನೇರ ನಿಯಂತ್ರಣ (ಸುರಕ್ಷತಾ ಅಧಿಕಾರಿಗಳು)',
      'drawer.reset': 'ಅನುಕರಣೆ ಮರುಹೊಂದಿಸಿ',
      'webcam.start': 'ವೆಬ್‌ಕ್ಯಾಮ್ AI ಪ್ರಾರಂಭಿಸಿ',
      'webcam.stop': 'ನಿಲ್ಲಿಸಿ',
      'webcam.zone': 'ಕ್ಯಾಮೆರಾ ವಲಯ',
      'webcam.saturation': '100% ಜನದಟ್ಟಣೆ ಎಂದರೆ ಎಷ್ಟು ಜನ',
      'webcam.privacy': 'ವೀಡಿಯೊವನ್ನು ಈ ಸಾಧನದಲ್ಲೇ ವಿಶ್ಲೇಷಿಸಲಾಗುತ್ತದೆ. ಏನನ್ನೂ ಅಪ್‌ಲೋಡ್ ಮಾಡುವುದಿಲ್ಲ.',
      'webcam.readout': 'ಕಾಣುತ್ತಿರುವ ಜನ: {n} · ಸರಾಸರಿ {s} · {p}% ({level})',
      'webcam.loading': 'AI ಮಾದರಿ ತೆರೆಯಲಾಗುತ್ತಿದೆ…',
      'webcam.starting': 'ಕ್ಯಾಮೆರಾ ಪ್ರಾರಂಭಿಸಲಾಗುತ್ತಿದೆ…',
      'webcam.backend_webgl': 'AI ವ್ಯವಸ್ಥೆ: WebGL',
      'webcam.backend_cpu': 'AI ವ್ಯವಸ್ಥೆ: CPU (ನಿಧಾನ)',
      'webcam.chip': 'ವೆಬ್‌ಕ್ಯಾಮ್ AI ಚಾಲನೆಯಲ್ಲಿದೆ · {feed} · {p}%',
      'webcam.err.lib': 'ಅಗತ್ಯ ಲೈಬ್ರರಿ ತೆರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'webcam.err.model': 'AI ಮಾದರಿ ತೆರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'webcam.err.NotAllowedError': 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಕ್ಯಾಮೆರಾವನ್ನು ಅನುಮತಿಸಿ, ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'webcam.err.NotFoundError': 'ಈ ಸಾಧನದಲ್ಲಿ ಕ್ಯಾಮೆರಾ ಸಿಗಲಿಲ್ಲ.',
      'webcam.err.NotReadableError': 'ಕ್ಯಾಮೆರಾವನ್ನು ಇನ್ನೊಂದು ಆ್ಯಪ್ ಬಳಸುತ್ತಿದೆ. ಆ ಆ್ಯಪ್ ಮುಚ್ಚಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'webcam.err.insecure': 'ಕ್ಯಾಮೆರಾಕ್ಕೆ ಸುರಕ್ಷಿತ (https) ಸಂಪರ್ಕ ಬೇಕು.',
      'webcam.err.ended': 'ಕ್ಯಾಮೆರಾ ಸಂಪರ್ಕ ಕಡಿದುಹೋಗಿದೆ. ವೆಬ್‌ಕ್ಯಾಮ್ AI ನಿಲ್ಲಿಸಲಾಗಿದೆ.',
      'webcam.err.other': 'ಕ್ಯಾಮೆರಾ ಪ್ರಾರಂಭಿಸಲಾಗಲಿಲ್ಲ.',
      'webcam.err.live': 'ಲೈವ್ ಅಪ್‌ಡೇಟ್ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ ({code}). ಎಣಿಕೆ ಈ ಸಾಧನದಲ್ಲಿ ಮಾತ್ರ ಮುಂದುವರಿಯುತ್ತದೆ.',
      'webcam.err.other': 'ಕ್ಯಾಮೆರಾ ಪ್ರಾರಂಭಿಸಲಾಗಲಿಲ್ಲ.',
      'webcam.retry': 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
      'zone.value': '{p}%',
      'zone.valuetext': '{p} ಶೇಕಡಾ, {level} ಜನದಟ್ಟಣೆ',
      'zone.people': 'ಸುಮಾರು {n} ಜನ',
      'zone.live_applies': 'ಲೈವ್ ಮೌಲ್ಯ {p}% ಅನ್ವಯಿಸುತ್ತದೆ',
      'level.CLEAR': 'ಸುಗಮ',
      'level.MODERATE': 'ಮಧ್ಯಮ',
      'level.HEAVY': 'ತೀವ್ರ',
      'level.word.CLEAR': 'ಸುಗಮ',
      'level.word.MODERATE': 'ಮಧ್ಯಮ',
      'level.word.HEAVY': 'ತೀವ್ರ',
      'source.SIMULATED': 'ಅನುಕರಣೆ',
      'source.WEBCAM_AI': 'ವೆಬ್‌ಕ್ಯಾಮ್ AI',
      'source.MANUAL': 'ಕೈಯಾರೆ',
      'source.CCTV_ANALYTICS': 'CCTV ವಿಶ್ಲೇಷಣೆ',
      'source.updated': '{age} ನವೀಕರಿಸಲಾಗಿದೆ',
      'hazard.edit': 'ನಕ್ಷೆಯಲ್ಲಿ ಅಪಾಯಗಳನ್ನು ಸಂಪಾದಿಸಿ',
      'hazard.edit_banner': 'ಅಪಾಯ ಸಂಪಾದನೆ — ಮುಚ್ಚಲು ಅಥವಾ ತೆರೆಯಲು ಕಾರಿಡಾರ್, ಮೆಟ್ಟಿಲು, ಲಿಫ್ಟ್ ಅಥವಾ ನಿರ್ಗಮನವನ್ನು ಒತ್ತಿ',
      'hazard.type': 'ಅಪಾಯದ ಪ್ರಕಾರ',
      'hazard.SMOKE': 'ಹೊಗೆ',
      'hazard.FIRE': 'ಬೆಂಕಿ',
      'hazard.BLOCKED': 'ಮುಚ್ಚಲಾಗಿದೆ',
      'hazard.OUT_OF_SERVICE': 'ಸೇವೆಯಲ್ಲಿಲ್ಲ',
      'hazard.OTHER': 'ಇತರೆ',
      'hazard.presets': 'ಒಂದೇ ಒತ್ತಿನ ಅಪಾಯಗಳು',
      'hazard.active': 'ಮುಚ್ಚಿದ ಭಾಗಗಳು',
      'hazard.none': 'ಯಾವುದೇ ಭಾಗ ಮುಚ್ಚಿಲ್ಲ.',
      'hazard.remove': '{name} ತೆರೆಯಿರಿ',
      'hazard.clear_all': 'ಎಲ್ಲವನ್ನೂ ತೆರವುಗೊಳಿಸಿ',
      'hazard.blocked_toast': '{name} ಮುಚ್ಚಲಾಗಿದೆ',
      'hazard.unblocked_toast': '{name} ತೆರೆಯಲಾಗಿದೆ',
      'hazard.filter': 'ಭಾಗಗಳನ್ನು ಹುಡುಕಿ',
      'hazard.list': 'ಮುಚ್ಚಬಹುದಾದ ಎಲ್ಲಾ ಭಾಗಗಳು',
      'hazard.unpublished': '{n} ಪ್ರಕಟಿಸದ ಬದಲಾವಣೆಗಳು',
      'hazard.publish': 'ಎಲ್ಲರಿಗೂ ಪ್ರಕಟಿಸಿ',
      'hazard.discard': 'ತ್ಯಜಿಸಿ',
      'hazard.keep': 'ಸಂಪಾದನೆ ಮುಂದುವರಿಸಿ',
      'hazard.publish_title': 'ಅಪಾಯದ ಬದಲಾವಣೆಗಳನ್ನು ಪ್ರಕಟಿಸಬೇಕೆ?',
      'hazard.publish_text': '{n} ಅಪಾಯದ ಬದಲಾವಣೆಗಳನ್ನು ಪ್ರಕಟಿಸಬೇಕೆ? ಈ ಕಟ್ಟಡದ ನ್ಯಾವಿಗೇಟರ್ ಬಳಸುವ ಎಲ್ಲರ ಮಾರ್ಗ ಬದಲಾಗುತ್ತದೆ, ಹೊಗೆ ಅಥವಾ ಬೆಂಕಿ ಅಪಾಯಗಳಿಗೆ ಸ್ಥಳಾಂತರ ಎಚ್ಚರಿಕೆ ಕಾಣುತ್ತದೆ.',
      'hazard.published': 'ಪ್ರಕಟಿಸಲಾಗಿದೆ · ಸ್ಥಿತಿ ಆವೃತ್ತಿ {v}',
      'hazard.not_saved': 'ಉಳಿಸಲಾಗಿಲ್ಲ — ದತ್ತಾಂಶಕೋಶ ಲಭ್ಯವಿಲ್ಲ. ಅಪಾಯಗಳನ್ನು ಪ್ರಕಟಿಸಲಾಗಿಲ್ಲ.',
      'hazard.clear_title': 'ಎಲ್ಲಾ ಲೈವ್ ಅಪಾಯಗಳನ್ನು ತೆರವುಗೊಳಿಸಬೇಕೆ?',
      'hazard.clear_text': 'ಇದು ನ್ಯಾವಿಗೇಟರ್ ಬಳಸುವ ಎಲ್ಲರಿಗೂ ಎಲ್ಲಾ ಅಪಾಯಗಳನ್ನು ತೆಗೆದುಹಾಕುತ್ತದೆ.',
      'hazard.flight_choose': 'ಯಾವ ಮೆಟ್ಟಿಲು ಸಾಲು?',
      'hazard.leave_title': 'ಪ್ರಕಟಿಸದ ಬದಲಾವಣೆಗಳಿವೆ',
      'hazard.leave_text': 'ಅವುಗಳನ್ನು ಎಲ್ಲರಿಗೂ ಪ್ರಕಟಿಸಿ, ತ್ಯಜಿಸಿ, ಅಥವಾ ಸಂಪಾದನೆ ಮುಂದುವರಿಸಿ.',
      'element.edge': '{a} ರಿಂದ {b}',
      'element.lift': 'ಲಿಫ್ಟ್ (ಎಲ್ಲಾ ಮಹಡಿಗಳು)',
      'admin.key': 'ನಿರ್ವಾಹಕ ಕೀ',
      'admin.show': 'ಕೀ ತೋರಿಸಿ',
      'admin.hide': 'ಕೀ ಮರೆಮಾಡಿ',
      'admin.verify': 'ಪರಿಶೀಲಿಸಿ',
      'admin.verified': 'ಕೀ ದೃಢೀಕರಿಸಲಾಗಿದೆ. ನೇರ ನಿಯಂತ್ರಣ ಲಭ್ಯವಿದೆ.',
      'admin.invalid': 'ಈ ಕೀ ಮಾನ್ಯವಲ್ಲ. ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'admin.disabled': 'ಈ ಸರ್ವರ್‌ನಲ್ಲಿ ನೇರ ನಿಯಂತ್ರಣ ಹೊಂದಿಸಿಲ್ಲ.',
      'admin.rate_limited': 'ಈ ನೆಟ್‌ವರ್ಕ್‌ನಿಂದ ತುಂಬಾ ಪ್ರಯತ್ನಗಳು. ಸ್ವಲ್ಪ ಕಾದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'admin.network': 'ಸರ್ವರ್ ತಲುಪಲಾಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'admin.scope': 'ನಿಯಂತ್ರಣ ವ್ಯಾಪ್ತಿ',
      'admin.scope_sim': 'ಅನುಕರಣೆ',
      'admin.scope_live': 'ಲೈವ್',
      'admin.queue': 'ರಕ್ಷಣಾ ಎಚ್ಚರಿಕೆಗಳು',
      'admin.queue_empty': 'ಯಾವುದೇ ತೆರೆದ ರಕ್ಷಣಾ ಎಚ್ಚರಿಕೆ ಇಲ್ಲ.',
      'admin.ack': 'ಸ್ವೀಕರಿಸಿ',
      'admin.resolve': 'ಪರಿಹರಿಸಲಾಗಿದೆ',
      'admin.cancel_alert': 'ಎಚ್ಚರಿಕೆ ರದ್ದುಮಾಡಿ',
      'admin.confirm_resolve': 'ಈ ಎಚ್ಚರಿಕೆಯನ್ನು ಪರಿಹರಿಸಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಬೇಕೆ?',
      'admin.confirm_cancel': 'ಈ ಎಚ್ಚರಿಕೆಯನ್ನು ರದ್ದುಮಾಡಬೇಕೆ? ತಪ್ಪಾಗಿ ಕಳುಹಿಸಿದ್ದರೆ ಮಾತ್ರ ಹೀಗೆ ಮಾಡಿ.',
      'admin.followup': '{reference} ಗೆ ಮುಂದುವರಿದ ಮಾಹಿತಿ',
      'admin.people': '{n} ಜನ',
      'admin.age': '{n} ನಿಮಿಷಗಳ ಹಿಂದೆ',
      'admin.just_now': 'ಈಗಷ್ಟೇ',
      'admin.slider_set': '{feed} ಅನ್ನು ಎಲ್ಲರಿಗೂ {p}% ಗೆ ಹೊಂದಿಸಲಾಗಿದೆ',
      'admin.undo': 'ಹಿಂತೆಗೆದುಕೊಳ್ಳಿ',
      'admin.refresh': 'ನವೀಕರಿಸಿ',
      'common.cancel': 'ರದ್ದುಮಾಡಿ',
      'common.close': 'ಮುಚ್ಚಿ',
      'common.confirm': 'ದೃಢೀಕರಿಸಿ',
      'common.undo': 'ಹಿಂತೆಗೆದುಕೊಳ್ಳಿ',
      'common.dismiss': 'ಮುಚ್ಚಿ',
      'common.loading': 'ತೆರೆಯಲಾಗುತ್ತಿದೆ…',
      'common.retry': 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
      'common.yes': 'ಹೌದು',
      'common.no': 'ಇಲ್ಲ',
      'common.network_error': 'ಸರ್ವರ್ ತಲುಪಲಾಗಲಿಲ್ಲ.',
      'plaques.title': 'ಮಹಡಿ QR ಫಲಕಗಳನ್ನು ಮುದ್ರಿಸಿ',
      'plaques.lead': 'ಪ್ರತಿ QR ಸ್ಥಳಕ್ಕೆ ಒಂದು A4 ಫಲಕ, ಮುದ್ರಿಸಿ ಅಳವಡಿಸಲು ಸಿದ್ಧ.',
      'plaques.floors': 'ಮುದ್ರಿಸಬೇಕಾದ ಮಹಡಿಗಳು',
      'plaques.all': 'ಎಲ್ಲವನ್ನೂ ಆರಿಸಿ',
      'plaques.none': 'ಯಾವುದನ್ನೂ ಆರಿಸಬೇಡಿ',
      'plaques.base': 'ಮೂಲ URL',
      'plaques.base_hint': 'ಪ್ರತಿ QR ಕೋಡ್ ಈ ವಿಳಾಸದಲ್ಲಿ ನ್ಯಾವಿಗೇಟರ್ ತೆರೆಯುತ್ತದೆ.',
      'plaques.base_error': 'ಸೈಟ್‌ನ ಪೂರ್ಣ https:// ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ, ಡೊಮೇನ್ ಹೆಸರಿನ ನಂತರ ಏನನ್ನೂ ಸೇರಿಸಬೇಡಿ (http:// ಕೇವಲ localhost ಗೆ ಮಾತ್ರ).',
      'plaques.index': 'ಅಳವಡಿಕೆಯ ಪಟ್ಟಿ ಸೇರಿಸಿ',
      'plaques.count': '{n} ಫಲಕಗಳನ್ನು ಆರಿಸಲಾಗಿದೆ',
      'plaques.print': 'ಫಲಕಗಳನ್ನು ಮುದ್ರಿಸಿ',
      'plaques.local_warning': 'ಈ QR ಕೋಡ್‌ಗಳು {host} ಕಡೆಗೆ ಸೂಚಿಸುತ್ತವೆ, ಕ್ಯಾಂಪಸ್‌ನ ಫೋನ್‌ಗಳು ಅದನ್ನು ತಲುಪಲಾರವು. ಮುದ್ರಿಸುವ ಮೊದಲು ಮೂಲ URL ಅನ್ನು ಸಾರ್ವಜನಿಕ ಸೈಟ್‌ಗೆ ಬದಲಿಸಿ.',
      'plaques.confirm_title': '{host} ಗಾಗಿ ಫಲಕಗಳನ್ನು ಮುದ್ರಿಸಬೇಕೆ?',
      'plaques.confirm_text': 'ಕ್ಯಾಂಪಸ್‌ನ ಫೋನ್‌ಗಳು {host} ತೆರೆಯಲಾರವು. ಪರೀಕ್ಷೆಗಾಗಿ ಮಾತ್ರ ಮುದ್ರಿಸಿ.',
      'plaques.confirm_yes': 'ಆದರೂ ಮುದ್ರಿಸಿ',
      'plaques.preview': 'ಮುನ್ನೋಟ',
      'plaques.loading': 'ಮಹಡಿ ನಕ್ಷೆಗಳನ್ನು ತೆರೆಯಲಾಗುತ್ತಿದೆ…',
      'plaques.lib_error': 'QR ಕೋಡ್ ಲೈಬ್ರರಿ ತೆರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'plaques.back': '← ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ',
      'chip.group': 'ತ್ವರಿತ ಗಮ್ಯಸ್ಥಾನಗಳು',
      'element.flight': '{name}, {a} — {b}',
      'hazard.title': '{type}: {name}',
      'live.graph': 'ನಕ್ಷೆ ಮಾಹಿತಿ {v}',
      'live.status': 'ಲೈವ್ ಮಾಹಿತಿ · ಸ್ಥಿತಿ {v}',
      'map.down': '{floor} — {via} ಮೂಲಕ',
      'map.down_aria': '{via} ಮೂಲಕ ಕೆಳಗೆ {floor} ಗೆ',
      'map.up_via': '{floor} — {via} ಮೂಲಕ',
      'map.up_aria': '{via} ಮೂಲಕ ಮೇಲೆ {floor} ಗೆ',
      'map.exit': 'ನಿರ್ಗಮನ',
      'map.exit_blocked': 'ನಿರ್ಗಮನ ಮುಚ್ಚಿದೆ',
      'map.lift_out': 'ಲಿಫ್ಟ್ ಸೇವೆಯಲ್ಲಿಲ್ಲ',
      'map.refuge': 'ಕಾಯುವ ಸ್ಥಳ',
      'map.caption.pass': 'ಆಡಳಿತ ಕಟ್ಟಡ · {floor} — ಮೆಟ್ಟಿಲು/ಲಿಫ್ಟ್ ಹಾದು ಹೋಗುವ ಮಹಡಿ (CAD ಬಾಕಿ)',
      'map.caption.exits': 'ಆಡಳಿತ ಕಟ್ಟಡ · {floor} — ಮೆಟ್ಟಿಲು/ಲಿಫ್ಟ್ ನಿರ್ಗಮನಗಳು (CAD ಬಾಕಿ)',
      'map.caption.cad': 'ಆಡಳಿತ ಕಟ್ಟಡ · {floor} — ಸಿಎಸ್‌ಇ',
      'map.refuge_title': 'ನಿಗದಿತ ಕಾಯುವ ಸ್ಥಳ — ರಕ್ಷಣಾ ನೆರವಿನ ಪ್ರದೇಶ (ಗೇಟ್ A4 ಅನುಮೋದನೆ ಬಾಕಿ)',
      'map.refuge_short': 'ಕಾಯಿರಿ',
      'nav.brand': 'ಬಿಐಇಟಿ · ಸಿಎಸ್‌ಇ ದಾರಿ ತೋರಿಸುವಿಕೆ',
      'nav.skip_panel': 'ನಿರ್ದೇಶನಗಳಿಗೆ ನೇರವಾಗಿ ಹೋಗಿ',
      'panel.label': 'ನಿರ್ದೇಶನಗಳು',
      'picker.anchors': 'QR ಫಲಕ ಸ್ಥಳಗಳು',
      'route.changed': 'ಮಾರ್ಗ ಬದಲಾಗಿದೆ: {reason}',
      'route.need_start': 'ನೀವು ಎಲ್ಲಿದ್ದೀರಿ? {dest} ಕಡೆಗೆ ಮಾರ್ಗ ನೋಡಲು ನಿಮ್ಮ ಪ್ರಾರಂಭ ಸ್ಥಳವನ್ನು ಆರಿಸಿ.',
      'scan.ok': 'ಸ್ಥಳ ದೃಢಪಟ್ಟಿದೆ:',
      'search.clear': 'ಹುಡುಕಾಟ ತೆರವುಗೊಳಿಸಿ',
      'search.results': 'ಹುಡುಕಾಟದ ಫಲಿತಾಂಶಗಳು',
      'sheet.cycle': 'ಫಲಕದ ಗಾತ್ರ ಬದಲಿಸಿ'
    }
  };

  // Plaque text is printed in both languages at once, so it lives beside the UI dictionary.
  var PLAQUE_TEXT = {
    header_en: 'BIET DAVANGERE · DEPT. OF CSE',
    header_sub_en: 'Smart Indoor Wayfinding',
    yah_en: 'YOU ARE HERE',
    scan_en: 'Scan with your phone camera to see where you are and get directions.',
    scan_kn: 'ಫೋನ್ ಕ್ಯಾಮೆರಾದಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ — ನೀವು ಎಲ್ಲಿದ್ದೀರಿ ಎಂದು ನೋಡಿ, ದಾರಿ ಪಡೆಯಿರಿ.',
    emergency_en: 'IN AN EMERGENCY',
    nearest_en: 'Nearest exit: {exit} via {via} · about {d} m',
    nearest_direct_en: 'Nearest exit: {exit} · about {d} m',
    nearest_kn: 'ಹತ್ತಿರದ ನಿರ್ಗಮನ: {exit} — {via} ಮೂಲಕ · ಸುಮಾರು {d} ಮೀ',
    nearest_direct_kn: 'ಹತ್ತಿರದ ನಿರ್ಗಮನ: {exit} · ಸುಮಾರು {d} ಮೀ',
    exit_here_en: 'This is an exit: {exit}',
    exit_here_kn: 'ಇದು ನಿರ್ಗಮನ ದ್ವಾರ: {exit}',
    refuge_line_en: 'Refuge: {refuge} (for those who cannot use stairs)',
    refuge_line_kn: 'ಆಶ್ರಯ: {refuge} (ಮೆಟ್ಟಿಲು ಬಳಸಲಾಗದವರಿಗೆ)',
    calls_en: 'Do not use the lift · Call 112 · Fire 101 · Ambulance 108',
    calls_kn: 'ಲಿಫ್ಟ್ ಬಳಸಬೇಡಿ · 112 · ಅಗ್ನಿಶಾಮಕ 101 · ಆಂಬ್ಯುಲೆನ್ಸ್ 108',
    security_en: ' · Campus Security {phone}',
    install_en: 'Install: centre {h} m above floor',
    refuge_header_en: '{label} · AREA OF RESCUE ASSISTANCE',
    refuge_title_en: 'If you cannot use the stairs during an emergency, stay here.',
    refuge_title_kn: 'ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ ಮೆಟ್ಟಿಲು ಬಳಸಲು ಸಾಧ್ಯವಾಗದಿದ್ದರೆ, ಇಲ್ಲೇ ಇರಿ.',
    refuge_sub_en: 'Scan to send an SOS with your exact location.',
    refuge_sub_kn: 'ನಿಮ್ಮ ನಿಖರ ಸ್ಥಳದೊಂದಿಗೆ SOS ಕಳುಹಿಸಲು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.',
    refuge_steps_en: ['Wait inside the marked zone, clear of the walkway.', 'Scan the code and press Send SOS.', 'Call 112 and say "Administrative Block, second floor, Wait Point by the Central Staircase".', 'Stay where rescuers can see you and signal to them.'],
    refuge_steps_kn: ['ಗುರುತಿಸಿದ ವಲಯದೊಳಗೆ, ನಡಿಗೆ ದಾರಿಯಿಂದ ದೂರ ಕಾಯಿರಿ.', 'ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ, "SOS ಕಳುಹಿಸಿ" ಒತ್ತಿ.', '112 ಗೆ ಕರೆ ಮಾಡಿ, "ಆಡಳಿತ ಕಟ್ಟಡ, ಎರಡನೇ ಮಹಡಿ, ಕೇಂದ್ರ ಮೆಟ್ಟಿಲುಗಳ ಬಳಿಯ ಕಾಯುವ ಸ್ಥಳ" ಎಂದು ಹೇಳಿ.', 'ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ಕಾಣುವಲ್ಲಿ ಇರಿ ಮತ್ತು ಅವರಿಗೆ ಸಂಕೇತ ನೀಡಿ.'],
    position_unknown_en: 'Mounting position to be confirmed on site',
    index_title_en: 'QR Plaque Installation Checklist — {building}',
    index_printed_en: 'Printed {date} · Base URL {base}',
    index_cols_en: ['Done', '#', 'Code', 'Plaque title', 'Floor', 'Mounting position', 'Height', 'Installed by / date']
  };

  // ---------------------------------------------------------------- pure helpers

  function fill(template, vars) {
    var v = vars || {};
    return String(template).replace(/\{([a-zA-Z_]+)\}/g, function (m, k) { return v[k] !== undefined && v[k] !== null ? String(v[k]) : m; });
  }

  function translate(key, lang, vars) {
    var table = I18N[lang === 'kn' ? 'kn' : 'en'];
    var s = table[key];
    if (s === undefined) { s = I18N.en[key]; }
    if (s === undefined) { return key; }
    return fill(s, vars);
  }

  function escapeHTML(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function shortName(name) {
    var s = String(name || '');
    var i = s.indexOf(' - ');
    if (i >= 0) { s = s.slice(0, i); }
    var j = s.indexOf(' – ');
    if (j >= 0) { s = s.slice(0, j); }
    return s.replace(/\s*\([^()]*\)\s*$/, '').trim();
  }

  function sentenceCase(s) {
    var t = String(s || '');
    return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : t;
  }

  function floorLabel(floor, lang) {
    if (!floor) { return ''; }
    return lang === 'kn' ? (floor.name_kn || floor.name) : sentenceCase(floor.name);
  }

  function nodeName(node, lang) { return lang === 'kn' ? (node.name_kn || node.name) : node.name; }

  function destLabel(node, lang) {
    var nm = nodeName(node, lang);
    return node.room_no && nm.indexOf(node.room_no) < 0 ? nm + ' (' + node.room_no + ')' : nm;
  }

  function fmtMeters(d) { return String(Math.round(Number(d) || 0)); }

  function fmtMinutes(etaS) { return String(Math.max(1, Math.round((Number(etaS) || 0) / 60))); }

  function plaqueUrl(origin, code) {
    return String(origin).replace(/\/+$/, '') + '/navigator.html?qr=' + encodeURIComponent(code);
  }

  var CODE_PATTERN = /^[A-Z0-9]+(?:_[A-Z0-9]+){1,4}$/;

  // In-app scanner payload validation (docs/04 §8.3).
  function parseQrPayload(text, graph, pageProtocol) {
    var payload = String(text === undefined || text === null ? '' : text).trim();
    var code = null;
    if (CODE_PATTERN.test(payload)) {
      code = payload;
    } else {
      var url = null;
      try { url = new URL(payload); } catch (err) { url = null; }
      if (!url) { return { ok: false, reason: 'NOT_WAYFINDING' }; }
      var proto = pageProtocol || 'https:';
      var protoOk = url.protocol === 'https:' || (url.protocol === 'http:' && proto === 'http:');
      if (!protoOk || !/\/navigator\.html$/.test(url.pathname)) { return { ok: false, reason: 'NOT_WAYFINDING' }; }
      code = url.searchParams.get('qr');
      if (!code) { return { ok: false, reason: 'NOT_WAYFINDING' }; }
    }
    var nodes = (graph && graph.nodes) || [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].code === code) {
        return nodes[i].is_qr_anchor ? { ok: true, code: code } : { ok: false, reason: 'NOT_ANCHOR', code: code };
      }
    }
    return { ok: false, reason: 'NOT_ANCHOR', code: code };
  }

  function isLocalHost(host) {
    var h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || /\.local$/.test(h)) { return true; }
    var m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) { return false; }
    var a = Number(m[1]); var b = Number(m[2]);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }

  // Base URL override of the plaque page (docs/05 §7.4.1): an https origin, or http for local hosts.
  function parseBaseUrl(text) {
    var s = String(text || '').trim();
    var url;
    try { url = new URL(s); } catch (err) { return { ok: false }; }
    var localHttp = url.protocol === 'http:' && isLocalHost(url.hostname);
    if (!(url.protocol === 'https:' || localHttp)) { return { ok: false }; }
    if ((url.pathname && url.pathname !== '/') || url.search || url.hash || url.username || url.password) { return { ok: false }; }
    return { ok: true, origin: url.origin, host: url.host, local: isLocalHost(url.hostname) };
  }

  var PURE = {
    I18N: I18N,
    PLAQUE_TEXT: PLAQUE_TEXT,
    t: translate,
    fill: fill,
    escapeHTML: escapeHTML,
    shortName: shortName,
    sentenceCase: sentenceCase,
    floorLabel: floorLabel,
    nodeName: nodeName,
    destLabel: destLabel,
    fmtMeters: fmtMeters,
    fmtMinutes: fmtMinutes,
    plaqueUrl: plaqueUrl,
    parseQrPayload: parseQrPayload,
    isLocalHost: isLocalHost,
    parseBaseUrl: parseBaseUrl
  };

  if (!HAS_DOM) { return PURE; }

  // ================================================================ browser-only part

  var BW = {};
  Object.keys(PURE).forEach(function (k) { BW[k] = PURE[k]; });

  var SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------------------------------------------------------------- storage and language

  function storeGet(key, fallback) {
    try { var v = window.localStorage.getItem(key); return v === null ? fallback : v; } catch (err) { return fallback; }
  }
  function storeSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (err) { return false; }
  }
  function storeDel(key) {
    try { window.localStorage.removeItem(key); } catch (err) { return; }
  }
  BW.storeGet = storeGet;
  BW.storeSet = storeSet;
  BW.storeDel = storeDel;

  var initialLang = storeGet('bw.lang', null);
  if (initialLang !== 'en' && initialLang !== 'kn') {
    initialLang = /^kn\b/i.test((navigator.language || '')) ? 'kn' : 'en';
  }
  BW.lang = initialLang;

  BW.tr = function (key, vars) { return translate(key, BW.lang, vars); };

  BW.setLang = function (lang) {
    var l = lang === 'kn' ? 'kn' : 'en';
    BW.lang = l;
    storeSet('bw.lang', l);
    document.documentElement.setAttribute('lang', l);
    BW.applyI18n(document);
    document.dispatchEvent(new CustomEvent('bw:lang', { detail: { lang: l } }));
  };

  // data-i18n="key" sets text; data-i18n-attr="aria-label:key;placeholder:key2" sets attributes.
  BW.applyI18n = function (root) {
    var scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach(function (el) {
      var vars = el.dataset.i18nVars ? JSON.parse(el.dataset.i18nVars) : null;
      el.textContent = BW.tr(el.dataset.i18n, vars);
    });
    scope.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.dataset.i18nAttr.split(';').forEach(function (pair) {
        var p = pair.split(':');
        if (p.length === 2) { el.setAttribute(p[0].trim(), BW.tr(p[1].trim())); }
      });
    });
    scope.querySelectorAll('[data-lang-option]').forEach(function (el) {
      if (el.tagName === 'INPUT') { el.checked = el.value === BW.lang; }
    });
  };

  // Language segmented control: <fieldset class="seg" data-lang-switch> with radios value="en"/"kn".
  BW.bindLangSwitch = function (root) {
    (root || document).querySelectorAll('[data-lang-switch] input[type="radio"]').forEach(function (input) {
      input.checked = input.value === BW.lang;
      input.addEventListener('change', function () { if (input.checked) { BW.setLang(input.value); } });
    });
  };

  // ---------------------------------------------------------------- API client

  function ApiError(status, code, message, body, retryAfter) {
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.message = message || code;
    this.body = body || null;
    this.retryAfter = retryAfter || null;
  }
  ApiError.prototype = Object.create(Error.prototype);
  BW.ApiError = ApiError;

  BW.api = function (path, opts) {
    var o = opts || {};
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timeout = o.timeoutMs || 10000;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeout) : null;
    var headers = Object.assign({ Accept: 'application/json' }, o.headers || {});
    var init = { method: o.method || 'GET', headers: headers, credentials: 'same-origin', cache: o.cache || 'default' };
    if (o.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(o.body); }
    if (controller) { init.signal = controller.signal; }
    if (o.keepalive) { init.keepalive = true; }
    return fetch(path, init).then(function (res) {
      if (timer) { clearTimeout(timer); }
      if (res.status === 304) { return { status: 304, body: null, headers: res.headers }; }
      return res.text().then(function (text) {
        var body = null;
        if (text) { try { body = JSON.parse(text); } catch (err) { body = null; } }
        if (!res.ok) {
          var e = body && body.error ? body.error : {};
          var ra = res.headers.get('Retry-After');
          throw new ApiError(res.status, e.code || 'HTTP_' + res.status, e.message || res.statusText, body, ra ? Number(ra) : null);
        }
        return o.raw ? { status: res.status, body: body, headers: res.headers } : body;
      });
    }, function (err) {
      if (timer) { clearTimeout(timer); }
      var aborted = err && err.name === 'AbortError';
      throw new ApiError(0, aborted ? 'TIMEOUT' : 'NETWORK', aborted ? 'The request timed out.' : 'Network error.', null, null);
    });
  };

  // Graph cache: memory → localStorage → network (the service worker adds stale-while-revalidate).
  var graphMemo = {};
  BW.loadGraph = function (buildingId) {
    var key = 'bw.graph.' + (buildingId || 'default');
    if (graphMemo[key]) { return Promise.resolve(graphMemo[key]); }
    var cached = null;
    try { cached = JSON.parse(storeGet(key, 'null')); } catch (err) { cached = null; }
    var path = '/api/graph' + (buildingId ? '?building_id=' + encodeURIComponent(buildingId) : '');
    var headers = cached && cached.graph_version ? { 'If-None-Match': '"' + cached.graph_version + '"' } : {};
    return BW.api(path, { headers: headers, raw: true, timeoutMs: 8000 }).then(function (r) {
      var g = r.status === 304 ? cached : r.body;
      if (r.status !== 304 && g) { storeSet(key, JSON.stringify(g)); }
      graphMemo[key] = g;
      return g;
    }, function (err) {
      if (cached) { graphMemo[key] = cached; return cached; }
      throw err;
    });
  };
  BW.forgetGraph = function (buildingId) {
    delete graphMemo['bw.graph.' + (buildingId || 'default')];
  };

  var DEFAULT_CONFIG = {
    poll_interval_s: 10, poll_interval_emergency_s: 2, route_timeout_ms: 4000, campus_security_phone: null, hero_video_sources: [],
    emergency_numbers: [
      { label_en: 'Emergency (ERSS)', label_kn: 'ತುರ್ತು ಸಹಾಯ (ERSS)', number: '112' },
      { label_en: 'Fire', label_kn: 'ಅಗ್ನಿಶಾಮಕ', number: '101' },
      { label_en: 'Ambulance', label_kn: 'ಆಂಬ್ಯುಲೆನ್ಸ್', number: '108' }
    ]
  };
  var configPromise = null;
  BW.loadConfig = function () {
    if (!configPromise) {
      configPromise = BW.api('/api/config', { timeoutMs: 6000 }).then(function (c) {
        storeSet('bw.config', JSON.stringify(c));
        return c;
      }, function () {
        var cached = null;
        try { cached = JSON.parse(storeGet('bw.config', 'null')); } catch (err) { cached = null; }
        return Object.assign({}, DEFAULT_CONFIG, cached || {});
      });
    }
    return configPromise;
  };

  var scriptPromises = {};
  BW.loadScript = function (url, integrity) {
    if (scriptPromises[url]) { return scriptPromises[url]; }
    scriptPromises[url] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url;
      if (integrity) { s.integrity = integrity; }
      s.crossOrigin = 'anonymous';
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { delete scriptPromises[url]; s.remove(); reject(new Error('LIBRARY_LOAD_FAILED')); };
      document.head.appendChild(s);
    });
    return scriptPromises[url];
  };

  BW.LIBS = {
    html5qrcode: { url: 'https://unpkg.com/html5-qrcode@2.3.9/html5-qrcode.min.js', integrity: 'sha384-8GEJdirt7OvFgxhruTRoBm/DjHR65UAExCYejP7ePTa5Pk+iF2/UNJdpS4sZvmLj' },
    tfjs: { url: 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js', integrity: 'sha384-vE8hbVJ4lezako5rlvE7bY0BVzWlFhZncPlckrqNwcUQpVtgbENTgZ8TBbnPjZre' },
    cocossd: { url: 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js', integrity: 'sha384-7qLdgfEQyO9ZQi9ArRHigK+IBto4XPk468jAqc+fnsXaZIcMAhQeLwzggRK7aESl' },
    qrcode: { url: 'https://cdn.jsdelivr.net/npm/qrcode@1.4.4/build/qrcode.min.js', integrity: 'sha384-0RsG1yo/crf/1Qc14sho26SXXOTngNCjgJw7fuvXBt9W/OChF/Ijx+aUuBDqQwEk' }
  };

  BW.uuid = function () {
    if (window.crypto && window.crypto.randomUUID) { return window.crypto.randomUUID(); }
    var b = new Uint8Array(16);
    window.crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 0x100).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  };

  BW.reducedMotion = function () {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };

  // ---------------------------------------------------------------- DOM helpers

  BW.el = function (tag, attrs, children) {
    var node = document.createElement(tag);
    applyAttrs(node, attrs);
    appendChildren(node, children);
    return node;
  };

  BW.svg = function (tag, attrs, children) {
    var node = document.createElementNS(SVG_NS, tag);
    applyAttrs(node, attrs);
    appendChildren(node, children);
    return node;
  };

  function applyAttrs(node, attrs) {
    if (!attrs) { return; }
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) { return; }
      if (k === 'text') { node.textContent = v; }
      else if (k === 'class') { node.setAttribute('class', v); }
      else if (k.indexOf('on') === 0 && typeof v === 'function') { node.addEventListener(k.slice(2), v); }
      else { node.setAttribute(k, v === true ? '' : String(v)); }
    });
  }

  function appendChildren(node, children) {
    if (children === undefined || children === null) { return; }
    (Array.isArray(children) ? children : [children]).forEach(function (c) {
      if (c === undefined || c === null || c === false) { return; }
      node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
  }

  BW.icon = function (name, cls) {
    var s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    var u = document.createElementNS(SVG_NS, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  };

  BW.clear = function (node) { while (node && node.firstChild) { node.removeChild(node.firstChild); } return node; };

  // ---------------------------------------------------------------- icon sprite (docs/05 §9)

  var ICONS = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>',
    'mic-off': '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6M4 4l16 16"/>',
    speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    'speaker-off': '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18v2M18 14h2"/>',
    camera: '<path d="M4 8.5h3.2L8.8 6h6.4l1.6 2.5H20V19H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
    torch: '<path d="M8.5 3.5h7V7l-1.5 3v10.5h-4V10L8.5 7z"/><path d="M8.5 7h7M12 13v2"/>',
    locate: '<circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="8"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22"/>',
    layers: '<path d="M12 4l9 5-9 5-9-5z"/><path d="M3 13.5l9 5 9-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    'chevron-left': '<path d="M14.5 6l-6 6 6 6"/>',
    'chevron-right': '<path d="M9.5 6l6 6-6 6"/>',
    'chevron-up': '<path d="M6 14.5l6-6 6 6"/>',
    'chevron-down': '<path d="M6 9.5l6 6 6-6"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.4"/>',
    warning: '<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
    print: '<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="1.5"/><path d="M7 14h10v6.5H7z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    cctv: '<path d="M3.5 7.5l11.5-3 2 6.5-11.5 3z"/><path d="M15.5 10.2l4 1.3M8 13.2V20H4"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
    phone: '<path d="M6.5 3.5h3L11 8l-2 1.5a11 11 0 0 0 5.5 5.5L16 13l4.5 1.5v3a2 2 0 0 1-2 2A15.5 15.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>',
    sos: '<circle cx="12" cy="12" r="2.5"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
    'exit-run': '<rect x="15.5" y="3" width="5" height="18" rx="0.5"/><circle cx="10.5" cy="4.8" r="1.9" fill="currentColor" stroke="none"/><path d="M9.5 8.3l-3.3 2.6M9.5 8.3l2.3 3.2 2.6.6M9.5 8.3l-.9 5.2 2.9 2.4.6 4.6M8.6 13.5l-2.4 3.7-2.7.2" stroke-width="2.1"/>',
    'refuge-shield': '<path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z" fill="currentColor" stroke="none"/><path d="M8.5 12l2.5 2.5 4.5-5" stroke="#FFFFFF" stroke-width="2"/>',
    wheelchair: '<circle cx="10" cy="4.5" r="1.8"/><path d="M10 7.5V14h5.5l2.5 5.5M10 10.5h4.5"/><path d="M7 11.5a5 5 0 1 0 7.2 6.2"/>',
    lift: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M12 3v18M7.5 10.5l1.5-2 1.5 2M13.5 13.5l1.5 2 1.5-2"/>',
    'lift-off': '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M12 3v18M4 4l16 16"/>',
    'stairs-up': '<path d="M3.5 20h4.5v-4h4v-4h4V8h4.5"/><path d="M14 3.5h5.5V9M19.5 3.5l-6 6"/>',
    'stairs-down': '<path d="M3.5 8h4.5v4h4v4h4v4h4.5"/><path d="M19.5 9.5V4H14M19.5 4l-6 6"/>',
    ramp: '<path d="M3 19h18L3 11.5z"/><path d="M8 9l3-3 3 3M11 6v6"/>',
    steps: '<path d="M4 19h5v-4.5h5V10h6"/><path d="M4 19h16"/>',
    wc: '<circle cx="7.5" cy="5" r="1.6"/><path d="M6 8.5h3l.5 6H5.5zM6.5 14.5V20M8.5 14.5V20M12 3v18"/><circle cx="16.5" cy="5" r="1.6"/><path d="M15 8.5h3l1.6 7h-6.2zM15.6 15.5V20M17.4 15.5V20"/>',
    fire: '<path d="M12 3c3 3.5 6 6.3 6 10.5a6 6 0 0 1-12 0c0-2.6 1.4-4.2 3-5.6 0 2 1 3.1 2.4 3.6C11.6 9 12 6 12 3z"/>',
    smoke: '<path d="M4 17c2-1.5 4-1.5 6 0s4 1.5 6 0 3-1.2 4-1.2M4 12.5c2-1.5 4-1.5 6 0s4 1.5 6 0 3-1.2 4-1.2M7 8c1.5-1.2 3-1.2 4.5 0s3 1.2 4.5 0"/>',
    blocked: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    'flag-arrive': '<path d="M6 21V4M6 4h11l-2.5 4 2.5 4H6"/>',
    'turn-left': '<path d="M15 20v-7a4 4 0 0 0-4-4H5M9 5L5 9l4 4"/>',
    'turn-right': '<path d="M9 20v-7a4 4 0 0 1 4-4h6M15 5l4 4-4 4"/>',
    straight: '<path d="M12 20V4M6 10l6-6 6 6"/>',
    'u-turn': '<path d="M7 20V9.5a5 5 0 0 1 10 0V15M13.5 12l3.5 3.5 3.5-3.5"/>'
  };
  BW.ICON_NAMES = Object.keys(ICONS);

  BW.injectSprite = function () {
    if (document.getElementById('bw-sprite')) { return; }
    var markup = '<svg xmlns="http://www.w3.org/2000/svg" id="bw-sprite" aria-hidden="true" focusable="false" hidden>' +
      Object.keys(ICONS).map(function (k) {
        return '<symbol id="i-' + k + '" viewBox="0 0 24 24">' + ICONS[k] + '</symbol>';
      }).join('') + '</svg>';
    var frag = document.createRange().createContextualFragment(markup);
    document.body.insertBefore(frag, document.body.firstChild);
  };

  // ---------------------------------------------------------------- toasts (docs/05 §7.0)

  var toastQueue = [];
  var toastShowing = null;
  function toastHost() {
    var host = document.getElementById('toasts');
    if (!host) {
      host = BW.el('div', { id: 'toasts', class: 'toasts' });
      document.body.appendChild(host);
    }
    return host;
  }
  // opts.urgent: a safety notice (reroute, route change) goes to the front and replaces the toast on screen.
  BW.toast = function (text, opts) {
    var o = opts || {};
    var item = { text: text, severity: o.severity || 'info', action: o.action || null, timeoutMs: o.timeoutMs, id: o.id || null };
    if (o.urgent) {
      toastQueue.unshift(item);
      if (toastShowing) { toastShowing.close(); return; }
    } else {
      toastQueue.push(item);
    }
    if (!toastShowing) { showNextToast(); }
  };
  BW.dismissToast = function (id) {
    if (toastShowing && (!id || toastShowing.id === id)) { toastShowing.close(); }
    toastQueue = toastQueue.filter(function (t) { return id && t.id !== id; });
  };
  function showNextToast() {
    var item = toastQueue.shift();
    if (!item) { toastShowing = null; return; }
    var host = toastHost();
    var icons = { info: 'info', success: 'check', warning: 'warning', danger: 'warning' };
    var node = BW.el('div', { class: 'toast', 'data-severity': item.severity, role: item.severity === 'danger' ? 'alert' : 'status' });
    node.appendChild(BW.el('span', { class: 'toast__icon' }, BW.icon(icons[item.severity] || 'info')));
    node.appendChild(BW.el('p', { class: 'toast__text', text: item.text }));
    var timer = null;
    var closed = false;
    var close = function () {
      if (closed) { return; }
      closed = true;
      if (timer) { clearTimeout(timer); }
      node.remove();
      toastShowing = null;
      setTimeout(showNextToast, 80);
    };
    if (item.action) {
      node.appendChild(BW.el('button', {
        type: 'button', class: 'btn btn--quiet toast__action', text: item.action.label,
        onclick: function () { close(); item.action.onClick(); }
      }));
    }
    if (item.severity === 'danger' || item.action) {
      node.appendChild(BW.el('button', { type: 'button', class: 'btn btn--quiet btn--icon toast__action', 'aria-label': BW.tr('common.dismiss'), onclick: close }, BW.icon('close')));
    }
    host.appendChild(node);
    toastShowing = { id: item.id, close: close };
    var ms = item.timeoutMs || (item.severity === 'warning' ? 8000 : 5000);
    if (item.severity !== 'danger') { timer = setTimeout(close, ms); }
  }

  // ---------------------------------------------------------------- dialogs

  BW.confirmDialog = function (opts) {
    return new Promise(function (resolve) {
      var dlg = BW.el('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title-' + Date.now() });
      var titleId = dlg.getAttribute('aria-labelledby');
      var body = BW.el('div', { class: 'dialog__body' }, [
        BW.el('h2', { id: titleId, text: opts.title }),
        opts.text ? BW.el('p', { text: opts.text }) : null
      ]);
      var actions = BW.el('div', { class: 'dialog__actions' });
      var result = null;
      var buttons = (opts.buttons || []).map(function (b) {
        var btn = BW.el('button', { type: 'button', class: 'btn ' + (b.className || 'btn--secondary'), text: b.label, onclick: function () { result = b.value; dlg.close(); } });
        actions.appendChild(btn);
        return { def: b, el: btn };
      });
      dlg.appendChild(body);
      dlg.appendChild(actions);
      dlg.addEventListener('cancel', function (ev) {
        if (opts.escValue !== undefined) { ev.preventDefault(); result = opts.escValue; dlg.close(); }
      });
      dlg.addEventListener('close', function () {
        dlg.remove();
        if (opts.returnFocus && opts.returnFocus.focus) { opts.returnFocus.focus(); }
        resolve(result === null && opts.escValue !== undefined ? opts.escValue : result);
      });
      document.body.appendChild(dlg);
      dlg.showModal();
      var focus = buttons.find(function (b) { return b.def.autofocus; }) || buttons[0];
      if (focus) { focus.el.focus(); }
    });
  };

  // ---------------------------------------------------------------- floor-plan renderer (docs/05 §8)

  var C = {
    canvas: '#F8FAFC', surface: '#FFFFFF', border: '#E2E8F0', wall: '#1E293B', corridor: '#F1F5F9', guide: '#CBD5E1',
    detail: '#94A3B8', ink: '#0F172A', muted: '#475569', route: '#1D4ED8', route50: '#EFF6FF', access: '#0F766E',
    amber: '#D97706', amberInk: '#92400E', crimson: '#DC2626', crimsonInk: '#B91C1C', crimson50: '#FEF2F2',
    refuge: '#B45309', refuge50: '#FFF7ED', exit: '#15803D'
  };
  BW.COLORS = C;

  // Plan zone tints (docs/05 §3.5): room kind → [fill, inner edge or null]. Screen plans only; print stays unfilled.
  var Z = {
    canvas: '#CBD5E1', corridor: '#F8FAFC', slab: '#94A3B8', slabEdge: '#64748B', selected: '#BFDBFE', liftShaft: '#E0E7FF',
    grid: '#B6C2D1', gridMajor: '#94A3B8', exitPad: ['#D1FAE5', '#10B981'],
    kinds: {
      LAB: ['#DBEAFE', '#60A5FA'], CLASSROOM: ['#FEF3C7', '#F59E0B'], HALL: ['#FEF3C7', '#F59E0B'],
      OFFICE: ['#CCFBF1', '#2DD4BF'], LIBRARY: ['#CCFBF1', '#2DD4BF'], FOYER: ['#D1FAE5', '#10B981'],
      REFUGE: ['#FFEDD5', '#F97316'], SERVICE: ['#F1F5F9', null], STAIR: ['#E2E8F0', null], LIFT: ['#F8FAFC', null],
      AMENITY: ['#FFFFFF', null]
    }
  };
  BW.ZONES = Z;

  var LINE = {
    full: { outline: 3, wall: 1.5, leaf: 1, detail: 0.75, fixture: 1.25, cut: 5, slab: 8 },
    mini: { outline: 1.5, wall: 1, leaf: 0.75, detail: 0.5, fixture: 0.75, cut: 4, slab: 10 },
    print: { outline: 0.667, wall: 0.467, leaf: 0.4, detail: 0.333, fixture: 0.4, cut: 1.6, slab: 0 }
  };

  function nsLine(x1, y1, x2, y2, attrs) {
    return BW.svg('line', Object.assign({ x1: x1, y1: y1, x2: x2, y2: y2, 'vector-effect': 'non-scaling-stroke' }, attrs || {}));
  }

  function zoneOf(kind, detail) {
    if (detail === 'print') {
      if (kind === 'FOYER') { return [C.canvas, null]; }
      if (kind === 'REFUGE') { return [C.refuge50, null]; }
      return [C.surface, null];
    }
    return Z.kinds[kind] || [C.surface, null];
  }

  function polyPoints(list) {
    return list.map(function (p) { return (Math.round(p[0] * 100) / 100) + ',' + (Math.round(p[1] * 100) / 100); }).join(' ');
  }

  // Side faces of a polygon extruded by (dx, dy): the edges whose outward normal faces the offset.
  function slabFaces(outline, dx, dy) {
    var n = outline.length; var area = 0; var faces = [];
    for (var i = 0; i < n; i++) { var p = outline[i]; var q = outline[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
    var sgn = area > 0 ? 1 : -1;
    for (var j = 0; j < n; j++) {
      var a = outline[j]; var b = outline[(j + 1) % n];
      var nx = (b[1] - a[1]) * sgn; var ny = -(b[0] - a[0]) * sgn;
      if (nx * dx + ny * dy > 0) {
        faces.push({ pts: [a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy]], side: Math.abs(nx) > Math.abs(ny) });
      }
    }
    return faces;
  }

  // Slab extrusion and stepped drop shadow towards the screen's south-east. In portrait the plan turns 90° clockwise,
  // so the same screen direction is plan north-east (docs/05 §8.1 layer 0).
  function slabGroup(outline, d, portrait) {
    var g = BW.svg('g', { 'data-slab': portrait ? 'portrait' : 'landscape' });
    var off = function (sx, sy) { return portrait ? [sy, -sx] : [sx, sy]; };
    var k = d / 8;
    [[10, 11, 0.06], [13, 15, 0.05], [17, 20, 0.03]].forEach(function (s) {
      var o = off(s[0] * k, s[1] * k);
      g.appendChild(BW.svg('polygon', { points: polyPoints(outline.map(function (p) { return [p[0] + o[0], p[1] + o[1]]; })), fill: C.ink, 'fill-opacity': s[2] }));
    });
    var v = off(d, d);
    slabFaces(outline, v[0], v[1]).forEach(function (f) {
      g.appendChild(BW.svg('polygon', { points: polyPoints(f.pts), fill: Z.slab, stroke: Z.slabEdge, 'stroke-width': 0.75, 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }));
      if (f.side) { g.appendChild(BW.svg('polygon', { points: polyPoints(f.pts), fill: C.ink, 'fill-opacity': 0.08 })); }
    });
    return g;
  }

  function gridPaths(cx, cy) {
    var x0 = Math.floor((cx - 1500) / 50) * 50; var x1 = x0 + 3000;
    var y0 = Math.floor((cy - 1260) / 50) * 50; var y1 = y0 + 2520;
    var minor = []; var major = [];
    for (var x = x0; x <= x1; x += 50) { (x % 250 === 0 ? major : minor).push('M' + x + ' ' + y0 + 'V' + y1); }
    for (var y = y0; y <= y1; y += 50) { (y % 250 === 0 ? major : minor).push('M' + x0 + ' ' + y + 'H' + x1); }
    return [minor.join(''), major.join('')];
  }

  // CAD plans (bw-plan/2, docs/03 §6.1, docs/05 §8.3.1): every shape comes from the extracted drawing.
  function spacePts(s) {
    if (s.pts) { return s.pts; }
    var r = s.rect;
    return [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3]]];
  }
  function segPath(list) {
    return list.map(function (l) { return 'M' + l[0] + ' ' + l[1] + 'L' + l[2] + ' ' + l[3]; }).join('');
  }
  function rectPath(list) {
    return list.map(function (r) { return 'M' + r[0] + ' ' + r[1] + 'h' + r[2] + 'v' + r[3] + 'h' + (-r[2]) + 'z'; }).join('');
  }
  BW.spacePts = spacePts;

  function drawPlan2(layers, plan, o, lw, screen, sfx) {
    var full = o.detail === 'full';
    var outline = polyPoints(plan.outline);
    var xs = plan.outline.map(function (p) { return p[0]; });
    var ys = plan.outline.map(function (p) { return p[1]; });
    var cx = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2;
    var cy = (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2;
    if (full) {
      var grid = gridPaths(cx, cy);
      layers.ground.appendChild(BW.svg('path', { d: grid[0], fill: 'none', stroke: Z.grid, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'shape-rendering': 'crispEdges', class: 'plan-grid' }));
      layers.ground.appendChild(BW.svg('path', { d: grid[1], fill: 'none', stroke: Z.gridMajor, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'shape-rendering': 'crispEdges', class: 'plan-grid' }));
    }
    if (plan.is_placeholder) {
      // Placeholder level: the 2F footprint as a ghost, the stacked cores and (on G) the exits.
      layers.spaces.appendChild(BW.svg('polygon', { points: outline, fill: screen ? Z.canvas : C.surface, 'fill-opacity': screen ? 0.6 : 1, stroke: C.detail,
        'stroke-width': 1.5, 'stroke-dasharray': '6 5', 'vector-effect': 'non-scaling-stroke', 'data-ghost': 'outline' }));
      (plan.cores || []).forEach(function (c) {
        var r = c.rect; var lift = c.id === 'LIFT';
        layers.fixtures.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: screen ? (lift ? Z.liftShaft : Z.kinds.STAIR[0]) : C.surface,
          stroke: C.ink, 'stroke-width': lw.wall, 'vector-effect': 'non-scaling-stroke', 'data-core': c.id }));
        if (lift) {
          layers.fixtures.appendChild(BW.svg('path', { d: 'M' + r[0] + ' ' + r[1] + 'L' + (r[0] + r[2]) + ' ' + (r[1] + r[3]) + 'M' + (r[0] + r[2]) + ' ' + r[1] + 'L' + r[0] + ' ' + (r[1] + r[3]),
            stroke: C.ink, 'stroke-width': lw.detail, 'vector-effect': 'non-scaling-stroke', fill: 'none' }));
        }
      });
      return;
    }
    if (screen && lw.slab) {
      layers.ground.appendChild(slabGroup(plan.outline, lw.slab, false));
      if (o.portraitSlab) {
        var ps = slabGroup(plan.outline, lw.slab, true);
        ps.setAttribute('display', 'none');
        layers.ground.appendChild(ps);
      }
    }
    // Slab: everything inside the outer walls that is not a room reads as circulation.
    layers.spaces.appendChild(BW.svg('polygon', { points: outline, fill: screen ? Z.corridor : C.corridor, 'data-kind': 'CORRIDOR' }));
    (plan.spaces || []).forEach(function (s) {
      var zone = zoneOf(s.kind, o.detail);
      var pts = polyPoints(spacePts(s));
      var attrs = { points: pts, fill: zone[0], 'data-space': s.id, 'data-kind': s.kind };
      if (s.node) { attrs['data-code'] = s.node; }
      layers.spaces.appendChild(BW.svg('polygon', attrs));
      if (s.kind === 'SERVICE') {
        layers.spaces.appendChild(BW.svg('polygon', { points: pts, fill: 'url(#bw-hatch-45' + sfx + ')', 'pointer-events': 'none' }));
      }
      if (s.zone) {
        layers.spaces.appendChild(BW.svg('polygon', { points: pts, fill: 'none', stroke: C.refuge, 'stroke-width': 1.5, 'stroke-dasharray': '5 4', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
      } else if (screen && zone[1]) {
        layers.spaces.appendChild(BW.svg('polygon', { points: pts, fill: 'none', stroke: zone[1], 'stroke-width': full ? 1.5 : 1, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
      }
    });
    // Walls (the CAD wall mass), structural columns and window glazing.
    if (plan.walls_d) { layers.walls.appendChild(BW.svg('path', { d: plan.walls_d, fill: screen ? C.wall : C.ink, 'fill-rule': 'evenodd', 'data-walls': 'cad' })); }
    if ((plan.columns || []).length) { layers.walls.appendChild(BW.svg('path', { d: rectPath(plan.columns), fill: C.ink, 'data-columns': plan.columns.length })); }
    if ((plan.windows || []).length) {
      var wd = segPath(plan.windows);
      layers.walls.appendChild(BW.svg('path', { d: wd, fill: 'none', stroke: '#FFFFFF', 'stroke-width': o.detail === 'print' ? 0.8 : 1.6, 'vector-effect': 'non-scaling-stroke', 'data-windows': plan.windows.length }));
      layers.walls.appendChild(BW.svg('path', { d: wd, fill: 'none', stroke: C.detail, 'stroke-width': o.detail === 'print' ? 0.3 : 0.6, 'vector-effect': 'non-scaling-stroke' }));
    }
    // Door leaves and swing arcs into the room each door serves (the CAD leaves the gap in the wall).
    (plan.doors || []).forEach(function (d) {
      var half = d.w / 2;
      var along = d.orient === 'h' ? [1, 0] : [0, 1];
      var a = d.orient === 'h' ? [d.x - half, d.y] : [d.x, d.y - half];
      var b = d.orient === 'h' ? [d.x + half, d.y] : [d.x, d.y + half];
      var normal = d.into || [0, 0];
      var leaves = d.w >= 18 ? [[a, 1, half], [b, -1, half]] : [[a, 1, d.w]];
      leaves.forEach(function (lf) {
        var hinge = lf[0]; var dir = lf[1]; var len = lf[2];
        var tip = [hinge[0] + normal[0] * len, hinge[1] + normal[1] * len];
        var far = [hinge[0] + along[0] * dir * len, hinge[1] + along[1] * dir * len];
        layers.openings.appendChild(nsLine(hinge[0], hinge[1], tip[0], tip[1], { stroke: C.wall, 'stroke-width': lw.leaf }));
        var cross = (tip[0] - hinge[0]) * (far[1] - hinge[1]) - (tip[1] - hinge[1]) * (far[0] - hinge[0]);
        layers.openings.appendChild(BW.svg('path', {
          d: 'M' + tip[0] + ' ' + tip[1] + ' A' + len + ' ' + len + ' 0 0 ' + (cross > 0 ? 1 : 0) + ' ' + far[0] + ' ' + far[1],
          fill: 'none', stroke: C.detail, 'stroke-width': lw.detail, 'vector-effect': 'non-scaling-stroke', 'data-door': d.space || ''
        }));
      });
    });
    // Staircases: core, curved landing, CAD treads and the flight divider.
    (plan.stairs || []).forEach(function (st) {
      var r = st.rect;
      var g = BW.svg('g', { 'data-stair': st.id, 'data-code': st.node });
      var fill = screen ? Z.kinds.STAIR[0] : C.surface;
      g.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: fill }));
      if (st.landing_d) { g.appendChild(BW.svg('path', { d: st.landing_d + 'Z', fill: fill })); }
      g.appendChild(BW.svg('path', { d: segPath(st.treads || []), fill: 'none', stroke: screen ? C.detail : C.ink, 'stroke-width': lw.detail, 'vector-effect': 'non-scaling-stroke' }));
      if (st.divider) { var dv = st.divider; g.appendChild(BW.svg('rect', { x: dv[0], y: dv[1], width: dv[2], height: dv[3], fill: screen ? C.wall : C.ink })); }
      layers.fixtures.appendChild(g);
    });
    (plan.steps || []).forEach(function (sp) {
      var r = sp.rect;
      var g = BW.svg('g', { 'data-steps': sp.id });
      g.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: screen ? Z.kinds.STAIR[0] : C.surface }));
      g.appendChild(BW.svg('path', { d: segPath(sp.lines || []), fill: 'none', stroke: C.ink, 'stroke-width': full ? 1 : lw.fixture, 'vector-effect': 'non-scaling-stroke' }));
      layers.fixtures.appendChild(g);
    });
    (plan.lifts || []).forEach(function (lf) {
      var sh = lf.shaft;
      var g = BW.svg('g', { 'data-lift': lf.id, 'data-code': lf.node });
      g.appendChild(BW.svg('rect', { x: sh[0], y: sh[1], width: sh[2], height: sh[3], fill: screen ? Z.liftShaft : C.surface, stroke: C.ink, 'stroke-width': lw.wall, 'vector-effect': 'non-scaling-stroke' }));
      g.appendChild(BW.svg('path', { d: 'M' + sh[0] + ' ' + sh[1] + 'L' + (sh[0] + sh[2]) + ' ' + (sh[1] + sh[3]) + 'M' + (sh[0] + sh[2]) + ' ' + sh[1] + 'L' + sh[0] + ' ' + (sh[1] + sh[3]),
        fill: 'none', stroke: C.ink, 'stroke-width': lw.detail, 'vector-effect': 'non-scaling-stroke' }));
      layers.fixtures.appendChild(g);
    });
    if (plan.fixtures && (plan.fixtures.lines || []).length) {
      layers.fixtures.appendChild(BW.svg('path', { d: segPath(plan.fixtures.lines), fill: 'none', stroke: C.detail, 'stroke-width': lw.detail, 'vector-effect': 'non-scaling-stroke', 'data-fixture-lines': '' }));
    }
    if (screen) {
      wcSpots(plan).forEach(function (w) {
        var use = BW.svg('use', { href: '#i-wc', x: w.x, y: w.y, width: w.size, height: w.size, color: C.ink, class: 'plan-wc' });
        layers.fixtures.appendChild(BW.svg('g', { fill: 'none', stroke: C.ink, 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, use));
      });
    }
    if (o.interactive) {
      (plan.spaces || []).forEach(function (s) {
        if (!s.node) { return; }
        layers.hit.appendChild(BW.svg('polygon', { points: polyPoints(spacePts(s)), fill: 'transparent', 'data-kind': 'space', 'data-space': s.id, 'data-code': s.node, class: 'hit-space' }));
      });
    }
  }

  // WC symbols in toilets with a navigation node, placed in the room's free corner away from its label anchor.
  function wcSpots(plan) {
    var out = [];
    (plan.spaces || []).forEach(function (s) {
      if (s.kind !== 'AMENITY' || !s.node) { return; }
      var r = s.rect; var size = Math.min(14, r[2] * 0.6, r[3] * 0.4);
      if (size < 8) { return; }
      var la = s.label_at || [r[0] + r[2] / 2, r[1] + r[3] / 2];
      var top = la[1] > r[1] + r[3] / 2;
      out.push({ x: r[0] + r[2] / 2 - size / 2, y: top ? r[1] + 3 : r[1] + r[3] - size - 3, size: size, space: s.id });
    });
    return out;
  }

  BW.buildFloorSVG = function (graph, floorCode, opts) {
    var o = Object.assign({ detail: 'full', lang: BW.lang, suffix: 'p', rootId: null, interactive: false, portraitSlab: false }, opts || {});
    var lw = LINE[o.detail] || LINE.full;
    var screen = o.detail !== 'print';
    var floor = graph.floors.filter(function (f) { return f.floor_code === floorCode; })[0];
    var plan = floor.plan;
    var vb = graph.building.viewbox;
    var sfx = '-' + o.suffix;
    var svg = BW.svg('svg', {
      class: 'plan plan--' + o.detail, viewBox: vb.join(' '), 'data-floor': floorCode, xmlns: SVG_NS,
      preserveAspectRatio: 'xMidYMid meet', focusable: 'false'
    });
    var defs = BW.svg('defs');
    var hatch = BW.svg('pattern', { id: 'bw-hatch-45' + sfx, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      BW.svg('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: C.guide, 'stroke-width': 1.2 }));
    var crowdHatch = BW.svg('pattern', { id: 'bw-hatch-crowd' + sfx, width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      BW.svg('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: C.crimson, 'stroke-width': 2, 'stroke-opacity': 0.5 }));
    defs.appendChild(hatch);
    defs.appendChild(crowdHatch);
    svg.appendChild(defs);
    var root = BW.svg('g', { class: 'plan-root' });
    if (o.rootId) { root.setAttribute('id', o.rootId); }
    svg.appendChild(root);
    var layers = {};
    ['ground', 'spaces', 'circulation', 'crowd', 'walls', 'openings', 'fixtures', 'hazards', 'route', 'markers', 'labels', 'hit'].forEach(function (name) {
      layers[name] = BW.svg('g', { 'data-layer': name });
      root.appendChild(layers[name]);
    });
    svg.__layers = layers;
    svg.__suffix = sfx;
    if (plan.schema === 'bw-plan/2') { drawPlan2(layers, plan, o, lw, screen, sfx); return svg; }

    var outline = plan.outline.map(function (p) { return p.join(','); }).join(' ');
    var xs = plan.outline.map(function (p) { return p[0]; });
    var ys = plan.outline.map(function (p) { return p[1]; });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var corr = plan.corridor && plan.corridor.rect;
    var corrCy = corr ? corr[1] + corr[3] / 2 : (minY + maxY) / 2;
    var midX = (minX + maxX) / 2;

    // 0 ground: drafting grid, slab extrusion with its shadow, exit thresholds
    if (o.detail === 'full') {
      var grid = gridPaths(midX, (minY + maxY) / 2);
      layers.ground.appendChild(BW.svg('path', { d: grid[0], fill: 'none', stroke: Z.grid, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'shape-rendering': 'crispEdges', class: 'plan-grid' }));
      layers.ground.appendChild(BW.svg('path', { d: grid[1], fill: 'none', stroke: Z.gridMajor, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'shape-rendering': 'crispEdges', class: 'plan-grid' }));
    }
    if (screen && lw.slab) {
      layers.ground.appendChild(slabGroup(plan.outline, lw.slab, false));
      if (o.portraitSlab) {
        var ps = slabGroup(plan.outline, lw.slab, true);
        ps.setAttribute('display', 'none');
        layers.ground.appendChild(ps);
      }
      (plan.exits || []).forEach(function (e) {
        var pad = e.orient === 'h'
          ? { x: e.x - e.w, y: e.y >= maxY ? e.y : e.y - 14, width: 2 * e.w, height: 14 }
          : { x: e.x >= maxX ? e.x : e.x - 14, y: e.y - e.w, width: 14, height: 2 * e.w };
        layers.ground.appendChild(BW.svg('rect', Object.assign(pad, { fill: Z.exitPad[0], stroke: Z.exitPad[1], 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'data-exit-pad': e.node })));
      });
    }

    // 1 spaces: zone tints, service hatch, inner edges
    layers.spaces.appendChild(BW.svg('polygon', { points: outline, fill: C.surface }));
    (plan.spaces || []).forEach(function (s) {
      var r = s.rect;
      var zone = zoneOf(s.kind, o.detail);
      var attrs = { x: r[0], y: r[1], width: r[2], height: r[3], fill: zone[0], 'data-space': s.id, 'data-kind': s.kind };
      if (s.node) { attrs['data-code'] = s.node; }
      layers.spaces.appendChild(BW.svg('rect', attrs));
      if (s.kind === 'SERVICE') {
        layers.spaces.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: 'url(#bw-hatch-45' + sfx + ')', 'pointer-events': 'none' }));
      }
      if (zone[1] && r[2] > 14 && r[3] > 14) {
        layers.spaces.appendChild(BW.svg('rect', { x: r[0] + 3, y: r[1] + 3, width: r[2] - 6, height: r[3] - 6, fill: 'none', stroke: zone[1], 'stroke-width': o.detail === 'full' ? 1.5 : 1, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
      }
    });

    // 2 circulation: corridor and its centreline flow ticks
    if (corr) {
      layers.circulation.appendChild(BW.svg('rect', { x: corr[0], y: corr[1], width: corr[2], height: corr[3], fill: screen ? Z.corridor : C.corridor, 'data-kind': 'CORRIDOR' }));
      if (screen) {
        layers.circulation.appendChild(nsLine(corr[0] + 8, corrCy, corr[0] + corr[2] - 8, corrCy, { stroke: C.guide, 'stroke-width': o.detail === 'full' ? 1.25 : 1, 'stroke-dasharray': '3 9', 'stroke-linecap': 'round' }));
      }
    }

    // 4 walls
    layers.walls.appendChild(BW.svg('polygon', { points: outline, fill: 'none', stroke: C.wall, 'stroke-width': lw.outline, 'stroke-linejoin': 'miter', 'vector-effect': 'non-scaling-stroke' }));
    (plan.spaces || []).forEach(function (s) {
      var r = s.rect;
      layers.walls.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: 'none', stroke: C.wall, 'stroke-width': lw.wall, 'vector-effect': 'non-scaling-stroke' }));
    });

    // 5 openings
    (plan.doors || []).forEach(function (d) {
      var half = d.w / 2;
      var onOutline = (d.orient === 'h' && (d.y <= minY || d.y >= maxY)) || (d.orient === 'v' && (d.x <= minX || d.x >= maxX));
      var a, b, along, normal;
      if (d.orient === 'h') { a = [d.x - half, d.y]; b = [d.x + half, d.y]; along = [1, 0]; }
      else { a = [d.x, d.y - half]; b = [d.x, d.y + half]; along = [0, 1]; }
      var roomSign;
      if (onOutline) {
        var outside = d.orient === 'h' ? (d.y >= maxY ? 1 : -1) : (d.x >= maxX ? 1 : -1);
        roomSign = d.swing === 'in' ? -outside : outside;
      } else {
        var away = d.orient === 'h' ? (d.y < corrCy ? -1 : 1) : (d.x < midX ? -1 : 1);
        roomSign = d.swing === 'out' ? -away : away;
      }
      normal = d.orient === 'h' ? [0, roomSign] : [roomSign, 0];
      var cutColor = onOutline ? (screen ? Z.exitPad[0] : C.canvas) : (screen ? Z.corridor : C.corridor);
      layers.openings.appendChild(nsLine(a[0], a[1], b[0], b[1], { stroke: cutColor, 'stroke-width': lw.cut, 'stroke-linecap': 'butt' }));
      if (d.swing === 'none') { return; }
      var leaves = d.w >= 30 ? [[a, 1, half], [b, -1, half]] : [[a, 1, d.w]];
      leaves.forEach(function (lf) {
        var hinge = lf[0]; var dir = lf[1]; var len = lf[2];
        var tip = [hinge[0] + normal[0] * len, hinge[1] + normal[1] * len];
        var far = [hinge[0] + along[0] * dir * len, hinge[1] + along[1] * dir * len];
        layers.openings.appendChild(nsLine(hinge[0], hinge[1], tip[0], tip[1], { stroke: C.wall, 'stroke-width': lw.leaf }));
        var cross = (tip[0] - hinge[0]) * (far[1] - hinge[1]) - (tip[1] - hinge[1]) * (far[0] - hinge[0]);
        layers.openings.appendChild(BW.svg('path', {
          d: 'M' + tip[0] + ' ' + tip[1] + ' A' + len + ' ' + len + ' 0 0 ' + (cross > 0 ? 1 : 0) + ' ' + far[0] + ' ' + far[1],
          fill: 'none', stroke: C.detail, 'stroke-width': lw.detail, 'vector-effect': 'non-scaling-stroke'
        }));
      });
    });
    (plan.exits || []).forEach(function (e) {
      var half = e.w / 2;
      var off = 3;
      if (e.orient === 'h') {
        var sy = e.y >= maxY ? e.y + off : e.y - off;
        layers.openings.appendChild(nsLine(e.x - half, sy, e.x + half, sy, { stroke: C.exit, 'stroke-width': o.detail === 'print' ? 2 : 4, 'data-exit-bar': e.node }));
      } else {
        var sx = e.x >= maxX ? e.x + off : e.x - off;
        layers.openings.appendChild(nsLine(sx, e.y - half, sx, e.y + half, { stroke: C.exit, 'stroke-width': o.detail === 'print' ? 2 : 4, 'data-exit-bar': e.node }));
      }
    });

    // 6 fixtures (geometry only; the navigator draws their text labels in the label layer, docs/05 §8.5)
    (plan.stairs || []).forEach(function (st) {
      var r = st.rect;
      var g = BW.svg('g', { 'data-stair': st.id, 'data-code': st.node });
      var y0 = r[1] + 18; var y1 = r[1] + r[3] - 4;
      if (screen) {
        var bands = Math.max(1, Math.floor((y1 - y0) / 6));
        for (var k = 0; k < bands; k++) {
          g.appendChild(BW.svg('rect', { x: r[0] + 1, y: y0 + k * 6, width: r[2] - 2, height: 6, fill: C.ink, 'fill-opacity': (0.06 * (k + 1) / bands).toFixed(3) }));
        }
      }
      for (var y = y0; y <= y1; y += 6) {
        if (screen) { g.appendChild(nsLine(r[0] + 3, y - 1.5, r[0] + r[2] - 3, y - 1.5, { stroke: '#FFFFFF', 'stroke-width': lw.detail })); }
        g.appendChild(nsLine(r[0] + 3, y, r[0] + r[2] - 3, y, { stroke: C.detail, 'stroke-width': lw.detail }));
      }
      var mid = r[0] + r[2] / 2;
      g.appendChild(nsLine(mid, y0, mid, y1, { stroke: C.wall, 'stroke-width': o.detail === 'full' ? 1 : lw.fixture }));
      var tx = r[0] + r[2] / 4;
      g.appendChild(nsLine(tx, y1 - 4, tx, y0 + 6, { stroke: C.ink, 'stroke-width': lw.fixture, 'stroke-linecap': 'round' }));
      g.appendChild(BW.svg('path', { d: 'M' + (tx - 4) + ' ' + (y0 + 13) + ' L' + tx + ' ' + (y0 + 5) + ' L' + (tx + 4) + ' ' + (y0 + 13), fill: 'none', stroke: C.ink, 'stroke-width': lw.fixture, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }));
      var cy = (y0 + y1) / 2;
      g.appendChild(nsLine(r[0], cy + 9, r[0] + r[2], cy - 9, { stroke: C.wall, 'stroke-width': o.detail === 'full' ? 1 : lw.wall }));
      layers.fixtures.appendChild(g);
    });
    (plan.lifts || []).forEach(function (lf) {
      var s = lf.shaft;
      var g = BW.svg('g', { 'data-lift': lf.id, 'data-code': lf.node });
      g.appendChild(BW.svg('rect', { x: s[0], y: s[1], width: s[2], height: s[3], fill: screen ? Z.liftShaft : C.surface, stroke: C.ink, 'stroke-width': lw.wall, 'vector-effect': 'non-scaling-stroke' }));
      g.appendChild(nsLine(s[0], s[1], s[0] + s[2], s[1] + s[3], { stroke: C.ink, 'stroke-width': lw.detail }));
      g.appendChild(nsLine(s[0] + s[2], s[1], s[0], s[1] + s[3], { stroke: C.ink, 'stroke-width': lw.detail }));
      g.appendChild(nsLine(s[0] + 6, s[1] + s[3], s[0] + s[2] - 6, s[1] + s[3], { stroke: C.ink, 'stroke-width': o.detail === 'print' ? 0.8 : 2 }));
      layers.fixtures.appendChild(g);
    });
    (plan.ramps || []).forEach(function (rp) {
      var r = rp.rect;
      var g = BW.svg('g', { 'data-ramp': rp.id, 'data-code': rp.node });
      g.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: C.surface, stroke: C.access, 'stroke-width': o.detail === 'print' ? 0.6 : 1.5, 'vector-effect': 'non-scaling-stroke' }));
      var cx = r[0] + r[2] / 2;
      for (var yy = r[1] + r[3] - 12; yy > r[1] + 8; yy -= 16) {
        g.appendChild(BW.svg('path', { d: 'M' + (cx - 5) + ' ' + (yy + 4) + ' L' + cx + ' ' + (yy - 2) + ' L' + (cx + 5) + ' ' + (yy + 4), fill: 'none', stroke: C.access, 'stroke-width': lw.fixture, 'vector-effect': 'non-scaling-stroke' }));
      }
      layers.fixtures.appendChild(g);
    });
    (plan.steps || []).forEach(function (sp) {
      var r = sp.rect;
      var g = BW.svg('g', { 'data-steps': 'steps' });
      for (var k2 = 0; k2 <= sp.risers; k2++) {
        var yk = r[1] + (r[3] / sp.risers) * k2;
        g.appendChild(nsLine(r[0], yk, r[0] + r[2], yk, { stroke: C.ink, 'stroke-width': o.detail === 'full' ? 1 : lw.fixture }));
      }
      layers.fixtures.appendChild(g);
    });
    (plan.spaces || []).forEach(function (s) {
      if (s.kind !== 'AMENITY') { return; }
      var r = s.rect;
      var size = 16;
      var use = BW.svg('use', { href: '#i-wc', x: r[0] + r[2] / 2 - size / 2, y: r[1] + r[3] / 2 - size / 2, width: size, height: size, color: C.ink, class: 'plan-wc' });
      var g = BW.svg('g', { fill: 'none', stroke: C.ink, 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, use);
      layers.fixtures.appendChild(g);
    });

    // 11 hit targets (spaces, inset 2 units so a hover outline sits inside the wall; nodes and edges are added by the navigator)
    if (o.interactive) {
      (plan.spaces || []).forEach(function (s) {
        if (!s.node) { return; }
        var r = s.rect;
        layers.hit.appendChild(BW.svg('rect', {
          x: r[0] + 2, y: r[1] + 2, width: r[2] - 4, height: r[3] - 4, fill: 'transparent', 'data-kind': 'space', 'data-space': s.id, 'data-code': s.node, class: 'hit-space'
        }));
      });
    }
    return svg;
  };

  // Fixture text labels and symbol boxes in plan units, for the navigator's collision-aware label layer (docs/05 §8.4–§8.5).
  // A label sits beside its anchor on the side given in plan units; "along" labels run with the fixture in landscape.
  BW.planFixtures = function (plan) {
    var labels = []; var boxes = [];
    if (plan.schema === 'bw-plan/2') {
      (plan.stairs || []).forEach(function (st) {
        var r = st.rect;
        boxes.push({ x: r[0], y: r[1], w: r[2], h: r[3], kind: 'stair' });
        if (st.up_at) { labels.push({ text: 'UP', ax: st.up_at[0], ay: st.up_at[1], side: [1, 0], color: C.ink, kind: 'up', node: st.node }); }
      });
      (plan.lifts || []).forEach(function (lf) { var sh = lf.shaft; boxes.push({ x: sh[0], y: sh[1], w: sh[2], h: sh[3], kind: 'lift' }); });
      (plan.steps || []).forEach(function (sp) {
        var r = sp.rect;
        boxes.push({ x: r[0], y: r[1], w: r[2], h: r[3], kind: 'steps' });
        var wide = r[2] > r[3];
        labels.push({ text: 'STEPS', ax: wide ? r[0] + r[2] / 2 : r[0] + r[2], ay: wide ? r[1] + r[3] : r[1] + r[3] / 2, side: wide ? [0, 1] : [1, 0], color: C.ink, kind: 'steps' });
      });
      wcSpots(plan).forEach(function (w) { boxes.push({ x: w.x, y: w.y, w: w.size, h: w.size, kind: 'wc' }); });
      (plan.doors || []).forEach(function (d) {
        var n = d.into || [0, 0]; var len = d.w >= 18 ? d.w / 2 : d.w;
        boxes.push(d.orient === 'h'
          ? { x: d.x - d.w / 2, y: n[1] > 0 ? d.y : d.y - len, w: d.w, h: len, kind: 'door' }
          : { x: n[0] > 0 ? d.x : d.x - len, y: d.y - d.w / 2, w: len, h: d.w, kind: 'door' });
      });
      return { labels: labels, boxes: boxes };
    }
    (plan.stairs || []).forEach(function (st) {
      var r = st.rect;
      var y0 = r[1] + 18; var y1 = r[1] + r[3] - 4;
      boxes.push({ x: r[0], y: y0, w: r[2], h: y1 - y0, kind: 'stair' });
      labels.push({ text: 'UP', ax: r[0] + r[2] / 4 + 2, ay: y1 - 6, side: [1, 0], color: C.ink, kind: 'up', node: st.node });
    });
    (plan.lifts || []).forEach(function (lf) {
      var s = lf.shaft;
      boxes.push({ x: s[0], y: s[1], w: s[2], h: s[3] + 2, kind: 'lift' });
    });
    (plan.ramps || []).forEach(function (rp) {
      var r = rp.rect;
      boxes.push({ x: r[0], y: r[1], w: r[2], h: r[3], kind: 'ramp' });
      labels.push({ text: 'RAMP ' + (rp.slope || ''), ax: r[0], ay: r[1] + r[3] / 2, side: [-1, 0], along: true, color: C.access, kind: 'ramp', node: rp.node });
    });
    (plan.steps || []).forEach(function (sp) {
      var r = sp.rect;
      boxes.push({ x: r[0], y: r[1], w: r[2], h: r[3], kind: 'steps' });
      labels.push({ text: sp.risers + ' STEPS', ax: r[0] + r[2], ay: r[1] + r[3] / 2, side: [1, 0], color: C.ink, kind: 'steps' });
    });
    (plan.spaces || []).forEach(function (s) {
      if (s.kind !== 'AMENITY') { return; }
      var r = s.rect;
      boxes.push({ x: r[0] + r[2] / 2 - 10, y: r[1] + r[3] / 2 - 10, w: 20, h: 20, kind: 'wc' });
    });
    // Door leaves and swing arcs, on the side each leaf swings to (the same rule as the renderer's openings layer).
    var xs = plan.outline.map(function (p) { return p[0]; });
    var ys = plan.outline.map(function (p) { return p[1]; });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var corr = plan.corridor && plan.corridor.rect;
    var corrCy = corr ? corr[1] + corr[3] / 2 : (minY + maxY) / 2;
    var midX = (minX + maxX) / 2;
    (plan.doors || []).forEach(function (d) {
      if (d.swing === 'none') { return; }
      var onOutline = (d.orient === 'h' && (d.y <= minY || d.y >= maxY)) || (d.orient === 'v' && (d.x <= minX || d.x >= maxX));
      var sign;
      if (onOutline) {
        var outside = d.orient === 'h' ? (d.y >= maxY ? 1 : -1) : (d.x >= maxX ? 1 : -1);
        sign = d.swing === 'in' ? -outside : outside;
      } else {
        var away = d.orient === 'h' ? (d.y < corrCy ? -1 : 1) : (d.x < midX ? -1 : 1);
        sign = d.swing === 'out' ? -away : away;
      }
      var len = d.w >= 30 ? d.w / 2 : d.w;
      boxes.push(d.orient === 'h'
        ? { x: d.x - d.w / 2, y: sign > 0 ? d.y : d.y - len, w: d.w, h: len, kind: 'door' }
        : { x: sign > 0 ? d.x : d.x - len, y: d.y - d.w / 2, w: len, h: d.w, kind: 'door' });
    });
    return { labels: labels, boxes: boxes };
  };

  // Static labels for mini and print plans (the navigator draws its own counter-scaled labels).
  BW.drawStaticLabels = function (svg, graph, floorCode, opts) {
    var o = Object.assign({ lang: BW.lang, size: 11, halo: 3, numbers: true, names: false }, opts || {});
    var layer = svg.__layers.labels;
    var floor = graph.floors.filter(function (f) { return f.floor_code === floorCode; })[0];
    var cad = floor.plan.schema === 'bw-plan/2';
    (floor.plan.spaces || []).forEach(function (s) {
      if (!s.room_no && !o.names) { return; }
      var r = cad && s.label_rect ? s.label_rect : s.rect;
      var cx = cad && s.label_at ? s.label_at[0] : r[0] + r[2] / 2; var cy = cad && s.label_at ? s.label_at[1] : r[1] + r[3] / 2;
      var text = s.room_no || '';
      if (o.names && s.kind !== 'SERVICE' && s.kind !== 'STAIR' && s.kind !== 'LIFT') {
        text = o.lang === 'kn' ? s.label_kn : s.label;
        if (s.room_no && text.indexOf(s.room_no) < 0) { text = s.room_no + ' ' + text; }
      }
      if (!text || (cad ? text.length * o.size * 0.62 > r[2] * 0.96 || o.size * 1.2 > r[3] : r[2] < 40)) { return; }
      // A refuge's shield marker sits at the room centre, so its number goes just below it.
      var dy = s.kind === 'REFUGE' ? o.size * 1.6 : 0;
      layer.appendChild(BW.svg('text', {
        x: cx, y: cy + dy + o.size * 0.35, 'text-anchor': 'middle', 'font-size': o.size, 'font-weight': 700, fill: C.ink,
        'font-family': o.lang === 'kn' ? 'Noto Sans Kannada, system-ui, sans-serif' : 'Public Sans, system-ui, sans-serif',
        'paint-order': 'stroke', stroke: '#FFFFFF', 'stroke-width': o.halo, 'stroke-linejoin': 'round', class: 'plan-static-label',
        'data-space': s.id, lang: o.lang === 'kn' && o.names ? 'kn' : null
      }, text));
    });
  };

  // Exit chips and refuge shields for mini and print plans.
  BW.drawSafetyMarkers = function (svg, graph, floorCode, opts) {
    var o = Object.assign({ scale: 1 }, opts || {});
    var layer = svg.__layers.markers;
    var floor = graph.floors.filter(function (f) { return f.floor_code === floorCode; })[0];
    var plan = floor.plan;
    var ys = plan.outline.map(function (p) { return p[1]; });
    var xs = plan.outline.map(function (p) { return p[0]; });
    var maxY = Math.max.apply(null, ys); var minX = Math.min.apply(null, xs); var maxX = Math.max.apply(null, xs);
    (plan.exits || []).forEach(function (e) {
      if (o.skip && o.skip === e.node) { return; }
      var w = 40 * o.scale; var h = 16 * o.scale;
      if (!e.orient) {
        // Placeholder ground exits (bw-plan/2) are points: the chip sits just above the point.
        var gp = BW.svg('g', { 'data-kind': 'exit-chip', 'data-code': e.node });
        gp.appendChild(BW.svg('rect', { x: e.x - w / 2, y: e.y - h - 6 * o.scale, width: w, height: h, rx: h / 2, fill: C.exit }));
        gp.appendChild(BW.svg('text', { x: e.x, y: e.y - h / 2 - 6 * o.scale + 3.6 * o.scale, 'text-anchor': 'middle', 'font-size': 10 * o.scale, 'font-weight': 700, fill: '#FFFFFF', 'font-family': 'Public Sans, system-ui, sans-serif', 'letter-spacing': 0.5 }, 'EXIT'));
        layer.appendChild(gp);
        return;
      }
      var cx = e.orient === 'h' ? e.x : (e.x <= minX ? e.x - w / 2 - 6 : e.x + w / 2 + 6);
      var cy = e.orient === 'h' ? (e.y >= maxY ? e.y + h / 2 + 8 : e.y - h / 2 - 8) : e.y;
      var g = BW.svg('g', { 'data-kind': 'exit-chip', 'data-code': e.node });
      g.appendChild(BW.svg('rect', { x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: h / 2, fill: C.exit }));
      g.appendChild(BW.svg('text', { x: cx, y: cy + 3.6 * o.scale, 'text-anchor': 'middle', 'font-size': 10 * o.scale, 'font-weight': 700, fill: '#FFFFFF', 'font-family': 'Public Sans, system-ui, sans-serif', 'letter-spacing': 0.5 }, 'EXIT'));
      layer.appendChild(g);
    });
    graph.nodes.filter(function (n) { return n.floor === floorCode && n.is_refuge; }).forEach(function (n) {
      var s = 18 * o.scale;
      var g = BW.svg('g', { 'data-kind': 'refuge-marker', 'data-code': n.code, color: C.refuge, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      g.appendChild(BW.svg('title', null, translate('map.refuge_title', o.lang || BW.lang)));
      g.appendChild(BW.svg('use', { href: '#i-refuge-shield', x: n.x - s / 2, y: n.y - s / 2, width: s, height: s }));
      layer.appendChild(g);
    });
  };

  // ---------------------------------------------------------------- service worker registration (docs/08 §5.2)

  BW.registerServiceWorker = function () {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) { return; }
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(function (err) { console.warn('Service worker registration failed', err); });
    });
  };

  // ---------------------------------------------------------------- boot

  BW.ready = function (fn) {
    if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', fn); } else { fn(); }
  };

  BW.ready(function () {
    document.documentElement.setAttribute('lang', BW.lang);
    BW.injectSprite();
    BW.applyI18n(document);
    BW.bindLangSwitch(document);
  });
  BW.registerServiceWorker();

  return BW;
}));
