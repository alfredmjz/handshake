import { useState, type ReactNode } from "react";
import type { HandKind } from "@/components/art/hand";
import { Check } from "lucide-react";
import { BookCover } from "@/components/book-cover";
import { ColorBoard } from "@/components/color-board";
import { StickerPicker } from "@/components/sticker-picker";
import { coverHsl, type CoverKey } from "@/lib/cover-colors";

const swatches = [
	["h0s1", "Coral"],
	["h2s1", "Apricot"],
	["h3s1", "Lemon"],
	["h7s1", "Mint"],
	["h10s1", "Sky"],
	["h12s2", "Periwinkle"],
	["h15s1", "Orchid"],
] as const;
type Props = {
	name: string;
	note?: string | null;
	kind: HandKind;
	sticker: string | null;
	color: CoverKey | null;
	fallback: CoverKey;
	onSticker?: (value: string | null) => void;
	onColor?: (value: CoverKey | null) => void;
	children?: ReactNode;
};
export function CoverEditor({ name, note, kind, sticker, color, fallback, onSticker, onColor, children }: Props) {
	const [expanded, setExpanded] = useState(false);
	const current = color ?? fallback;
	return (
		<div className="grid min-w-0 gap-section sm:grid-cols-[36%_1fr]">
			<div className="flex items-center justify-center gap-stack sm:flex-col sm:justify-start sm:gap-section">
				<BookCover
					name={name || "New group"}
					note={note}
					kind={kind}
					sticker={sticker}
					cover={color ?? fallback}
					className="w-2/5 shrink-0 sm:w-full"
				/>
				{children && <div className="flex min-w-0 flex-1 flex-col gap-stack sm:w-full">{children}</div>}
			</div>
			<div className="flex min-w-0 flex-col gap-section">
				{onSticker && (
					<fieldset className="min-w-0">
						<legend className="type-body-sm mb-control font-semibold">Sticker</legend>
						<StickerPicker value={sticker} onChange={onSticker} name={name} fallback={kind} />
					</fieldset>
				)}
				{onColor && (
					<fieldset className="min-w-0">
						<legend className="sr-only">Colour</legend>
						<div className="flex items-center justify-between">
							<span aria-hidden className="type-body-sm font-semibold">
								Colour
							</span>
							<button
								type="button"
								aria-expanded={expanded}
								className="type-label min-h-9 font-semibold text-primary underline-offset-4 hover:underline"
								onClick={() => setExpanded(!expanded)}
							>
								{expanded ? "Fewer colours" : "All colours"}
							</button>
						</div>
						<div className="flex justify-between">
							{swatches.map(([key, label], i) => {
								const custom = i === 0 && !swatches.some(([k]) => k === current);
								const shade = custom ? current : key;
								const active = shade === current;
								return (
									<button
										key={key}
										type="button"
										aria-pressed={active}
										aria-label={custom ? "Custom colour" : label}
										onClick={() => onColor(shade)}
										className="group flex aspect-square min-w-0 max-w-12 flex-1 touch-manipulation items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ring"
									>
										<span
											style={{ backgroundColor: `hsl(${coverHsl(shade)})` }}
											className="flex size-4/5 items-center justify-center rounded-full border border-ink/10 transition-transform duration-quick motion-safe:group-hover:scale-105 motion-safe:group-active:scale-95 group-aria-pressed:ring-2 group-aria-pressed:ring-ink group-aria-pressed:ring-offset-2 group-aria-pressed:ring-offset-paper"
										>
											{active && (
												<Check aria-hidden className="size-5 rounded-full bg-paper p-0.5 text-ink" strokeWidth={3} />
											)}
										</span>
									</button>
								);
							})}
						</div>
						{expanded && (
							<ColorBoard
								allowDefault={!children}
								value={color}
								fallback={fallback}
								className="mt-stack"
								onChange={onColor}
							/>
						)}
					</fieldset>
				)}
			</div>
		</div>
	);
}
