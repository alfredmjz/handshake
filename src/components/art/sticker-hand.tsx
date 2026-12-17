import type { ReactNode } from "react";

const paper = "hsl(var(--paper))",
	red = "hsl(var(--tomato))",
	gold = "hsl(var(--category-drinks))",
	sky = "hsl(var(--category-travel))",
	blue = "hsl(var(--cobalt))",
	green = "hsl(var(--category-groceries))",
	pink = "hsl(var(--category-fun))",
	ink = "hsl(var(--ink))";

// Keep the saved emoji keys so existing covers and name suggestions use the same drawings.
const objects: Record<string, [string, "palm" | "pinch" | "spin", ReactNode]> = {
	"✈️": [
		"Plane",
		"pinch",
		<g transform="rotate(-26 40 25)">
			<path fill={paper} d="M10 18l7 1 7 7 12-1-9-19 7 1 15 17 14 1q14 4 0 8l-15 1-16 12-6-1 10-12-21-1Z" />
			<path fill={blue} d="M11 19h6l6 7-9 1Z" />
			<path d="M49 28h1m5 0h1m5 0h1" />
		</g>,
	],
	"🧳": [
		"Suitcase",
		"palm",
		<>
			<path d="M34 15V6h12v9" />
			<rect x="17" y="14" width="46" height="30" rx="5" fill={gold} />
			<path d="M26 14v30m28-30v30" />
			<path fill={paper} d="M34 21l12 3-2 8-12-3Z" />
		</>,
	],
	"🏠": [
		"House",
		"palm",
		<>
			<path fill={paper} d="M21 24v21h39V23L40 8Z" />
			<path fill={red} d="M14 25L40 4l26 21-5 4-21-16-21 16Z" />
			<path fill={sky} d="M28 45V31h10v14m7-16h8v8h-8Z" />
		</>,
	],
	"🍽️": [
		"Dinner",
		"spin",
		<>
			<path fill={sky} d="M11 34h58l-9 8H21Z" />
			<path fill={paper} d="M17 34a23 21 0 0 1 46 0Z" />
			<circle fill={gold} cx="40" cy="9" r="4" />
			<path d="M25 28q2-6 8-8" />
		</>,
	],
	"🍻": [
		"Cheers",
		"pinch",
		<g transform="rotate(-9 40 24)">
			<path d="M53 19q22-4 11 16l-10 2" strokeWidth="5" />
			<path fill={gold} d="M25 12h31v31H25Z" />
			<path fill={paper} d="M25 21q-9-9 1-12 3-8 12-4 8-6 14 2 11 0 5 11l-8 1q-4 13-9 0Z" />
			<path d="M32 25v10m17-10v10" />
		</g>,
	],
	"🎉": [
		"Party",
		"pinch",
		<>
			<path fill={gold} d="M24 48l4-30q14 2 23 15Z" />
			<path fill={red} d="M26 31l1-8 17 14-7 4Z" />
			<path stroke={blue} d="M41 17q1-11 9-12m1 20q11-9 17-4" strokeWidth="4" />
			<path d="M24 6l4 4m26 28 7 3m-5-28 3-3" />
		</>,
	],
	"🏖️": [
		"Beach",
		"palm",
		<>
			<path fill={gold} d="M11 45q26-17 58 0Z" />
			<g transform="rotate(16 40 27)">
				<path d="M40 3v37" />
				<path fill={red} d="M14 23q20-35 52 0Z" />
				<path fill={paper} d="M31 23Q37-9 49 23Z" />
			</g>
		</>,
	],
	"🏔️": [
		"Mountains",
		"palm",
		<>
			<circle cx="54" cy="14" r="9" fill={gold} />
			<path fill={green} d="M8 44L33 6l12 20 8-7 19 25Z" />
			<path fill={paper} d="M20 26L33 6l12 20-10-4-5 7-5-6Z" />
		</>,
	],
	"🚗": [
		"Car",
		"palm",
		<>
			<path fill={red} d="M11 36l2-11 11-3 8-11h17l9 12 10 3 2 11H11Z" />
			<path fill={paper} d="M30 22l5-8h12l6 8Zm11-8v8" />
			<circle cx="24" cy="38" r="6" fill={ink} />
			<circle cx="56" cy="38" r="6" fill={ink} />
			<path stroke={paper} d="M23 38h2m30 0h2" />
		</>,
	],
	"🛒": [
		"Shopping",
		"palm",
		<>
			<path d="M10 8h8l10 27h31" />
			<path fill={sky} d="M21 15h44l-6 15H26Z" />
			<path d="M34 15l2 15m14-15-1 15m-25-8h38" />
			<circle cx="32" cy="41" r="3" fill={ink} />
			<circle cx="55" cy="41" r="3" fill={ink} />
		</>,
	],
	"🎂": [
		"Birthday",
		"palm",
		<>
			<path fill={pink} d="M18 23h44v21H18Z" />
			<path fill={paper} d="M18 30v-8q20-5 44 0v8q-6 7-12 0-5 8-10 0-7 7-12 0-4 7-10 0Z" />
			<path d="M40 19v-7M19 39h42" />
			<path fill={gold} d="M41 2q9 11-1 11-8-2 1-11Z" />
		</>,
	],
	"⚽": [
		"Football",
		"spin",
		<>
			<circle cx="40" cy="23" r="20" fill={paper} />
			<path
				fill={ink}
				d="M40 14l9 7-4 10H34l-3-10Zm0-11v11m9 7 10-4m-14 14 6 8m-17-8-6 8m3-18-10-4M24 12l6-6 3 4Zm31 0-6-6-3 4ZM20 24l4 6-1 4Zm40 0-4 6 1 4ZM34 42l6-4 6 4Z"
			/>
		</>,
	],
	"❤️": ["Heart", "pinch", <path fill={red} d="M39 45C-10 16 27-7 40 13 56-8 88 18 39 45Z" />],
};

export function heldLabel(emoji: string) {
	return (objects[emoji]?.[0] ?? emoji) + " in hand";
}

export function StickerHand({ emoji }: { emoji: string }) {
	const drawing = objects[emoji];
	const pose = drawing?.[1] ?? "palm";
	return (
		<svg viewBox="0 0 80 80" aria-hidden className="size-full overflow-hidden">
			<g className="doodle" strokeWidth={2.1}>
				{drawing?.[2] ?? (
					<text x="40" y="40" className="sticker-emoji" stroke="none" fill={ink} textAnchor="middle">
						{emoji}
					</text>
				)}
				{pose === "palm" ? (
					<>
						<path fill={paper} d="M6 56l11-4q8-11 20-7l12 2q7 3 0 7l15-7q10-5 8 2L51 64Q43 69 24 64L11 74Z" />
						<path d="M49 54l-14-1m26-4q3-6 8-5" />
						<path fill={sky} d="M-4 58l16-7 10 20-16 12H-4Z" />
						<path d="M7 55l10 19" />
					</>
				) : pose === "spin" ? (
					<>
						<path
							fill={paper}
							d="M29 82l-1-10q-7-6-9-14-1-6 4-4l11 8 2-15q1-7 6-3l1 12q5-7 9 0 6-4 8 2 7 0 4 8l-9 10 1 6Z"
						/>
						<path d="M43 56l-1 8m10-8-2 9m10-7-3 8M32 61q6 1 6 8" />
						<path fill={green} d="M25 82v-8l33 1 1 7Z" />
					</>
				) : (
					<>
						<path
							fill={paper}
							d="M56 83l-8-13q-15-6-20-18l-7-13q-2-8 5-6l10 11 11-8q7-4 8 4 9-1 8 7 7 0 7 9l-3 8 12 16Z"
						/>
						<path fill={paper} d="M39 59Q27 44 30 41l13-8q7-3 6 4l-10 9 9 5" />
						<path d="M55 40l-7 6m15 1-8 6m12-4-6 9" />
						<path fill={pink} d="M43 74l26-13 15 22H47Z" />
						<path d="M47 78l25-13" />
					</>
				)}
			</g>
		</svg>
	);
}
