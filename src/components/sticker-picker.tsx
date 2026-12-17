import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ImagePlus, Pencil, Smile } from "lucide-react";
import { toast } from "sonner";

import type { HandKind } from "@/components/art/hand";
import { CoverSticker } from "@/components/cover-sticker";
import { heldLabel } from "@/components/art/sticker-hand";
import { Input } from "@/components/ui/input";
import { stickerChoices, emojiSticker, HANDS, isEmoji, parseSticker } from "@/lib/cover-stickers";
import { stickerFromFile } from "@/lib/picture-file";
import { cn } from "@/lib/utils";

type StickerPickerProps = {
	// The chosen sticker, or null for the default.
	value: string | null;
	onChange: (value: string | null) => void;
	// The group's name, for stickers it brings to mind.
	name: string;
	// The hand shown by default.
	fallback: HandKind;
	className?: string;
};

const HAND_LABELS: Record<(typeof HANDS)[number], string> = {
	food: "Food hand",
	drinks: "Drinks hand",
	stay: "Stay hand",
	travel: "Travel hand",
	groceries: "Groceries hand",
	fun: "Fun hand",
	new: "Writing hand",
};

// Pick what goes on the cover: the default hand, an emoji the name brings to mind, one of the hands, a few common
// emoji, any emoji typed in, or a picture of your own. Arrow keys walk the choices.
export function StickerPicker({ value, onChange, name, fallback, className }: StickerPickerProps) {
	const [typed, setTyped] = useState("");
	const [reading, setReading] = useState(false);
	const file = useRef<HTMLInputElement>(null);
	const board = useRef<HTMLDivElement>(null);

	const currentPicture = parseSticker(value)?.kind === "image" ? value : null;
	const [picture, setPicture] = useState(currentPicture);
	useEffect(() => {
		if (currentPicture) setPicture(currentPicture);
	}, [currentPicture]);

	const photo = currentPicture ?? picture;
	const { choices, selected } = stickerChoices(name, fallback, value, photo, typed.trim());

	const labelOf = (choice: string | null) => {
		if (choice === null) return "Default";
		const sticker = parseSticker(choice);
		if (sticker?.kind === "hand") return HAND_LABELS[sticker.hand];
		if (sticker?.kind === "emoji") return heldLabel(sticker.emoji);
		return "Your picture";
	};

	const move = (event: KeyboardEvent) => {
		if (!(event.target instanceof HTMLElement) || !event.target.closest("[data-choice]")) return;
		const columns = getComputedStyle(board.current!).gridTemplateColumns.split(" ").length;
		const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
		if (!step) return;
		event.preventDefault();
		const index = choices.indexOf(selected);
		const target = index + step;
		const next =
			target < 0
				? choices.length - 1
				: target >= choices.length
					? index === choices.length - 1
						? 0
						: choices.length - 1
					: target;
		onChange(choices[next]);
		board.current?.querySelector<HTMLButtonElement>(`[data-choice="${next}"]`)?.focus();
	};

	const upload = async (picked: File | undefined) => {
		if (!picked) return;
		setReading(true);
		const sticker = await stickerFromFile(picked);
		setReading(false);
		if (sticker) onChange(sticker);
		else toast.error("That picture can't be used. Try a PNG, JPEG or WebP.");
	};

	return (
		<div className={cn("flex flex-col gap-control", className)}>
			<div className="relative" aria-busy={reading}>
				<div
					ref={board}
					role="radiogroup"
					aria-label="Sticker"
					onKeyDown={move}
					className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-0.5"
				>
					{choices.map((choice, i) => {
						const on = choice === selected;
						if (choice === photo && photo) return null;
						return (
							<button
								key={choice ?? "default"}
								type="button"
								role="radio"
								data-choice={i}
								aria-checked={on}
								aria-label={labelOf(choice)}
								title={labelOf(choice)}
								tabIndex={on ? 0 : -1}
								onClick={() => onChange(choice)}
								className={cn(
									"relative flex aspect-square touch-manipulation items-center justify-center rounded-md outline-hidden transition-[scale,background-color] duration-quick ease-out hover:bg-ink/5 motion-safe:active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
									on && "bg-primary/10 ring-1 ring-inset ring-primary"
								)}
							>
								{on && (
									<span
										aria-hidden
										className="absolute -right-0.5 -top-0.5 z-10 rounded-full bg-primary p-0.5 text-primary-foreground"
									>
										<Check className="size-3" strokeWidth={3} />
									</span>
								)}
								<CoverSticker sticker={choice} fallback={fallback} size="2.25rem" />
							</button>
						);
					})}
					<div className="relative col-span-full mt-3 size-14">
						{photo ? (
							<>
								<button
									type="button"
									role="radio"
									aria-label="Your picture"
									data-choice={choices.length - 1}
									aria-checked={selected === photo}
									tabIndex={selected === photo ? 0 : -1}
									onClick={() => onChange(photo)}
									className={cn(
										"relative size-full rounded-md bg-sunken transition-transform duration-quick hover:opacity-90 motion-safe:active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
										selected === photo && "ring-2 ring-primary ring-offset-2 ring-offset-paper"
									)}
								>
									<img src={photo} width={56} height={56} alt="" className="size-full rounded-md object-cover" />
									{selected === photo && (
										<span className="absolute -top-1 -left-1 rounded-full bg-primary p-0.5 text-primary-foreground">
											<Check aria-hidden className="size-3" strokeWidth={3} />
										</span>
									)}
								</button>
								<button
									type="button"
									aria-label="Replace picture"
									title="Replace picture"
									disabled={reading}
									onClick={() => file.current?.click()}
									className="absolute -right-3 -bottom-3 flex size-9 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring"
								>
									<span className="rounded-full border border-border bg-paper p-1.5 shadow-raised hover:bg-sunken">
										<Pencil aria-hidden className="size-3.5" />
									</span>
								</button>
							</>
						) : (
							<button
								type="button"
								aria-label="Upload a picture"
								title="Upload a picture"
								disabled={reading}
								onClick={() => file.current?.click()}
								className="flex size-full items-center justify-center rounded-md border border-dashed border-ink/40 bg-sunken text-ink transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
							>
								<ImagePlus aria-hidden className="size-6" />
							</button>
						)}
					</div>
				</div>
				<div className="absolute inset-x-0 bottom-0 ml-20 flex h-14 items-center gap-control">
					<Smile aria-hidden className="size-5 shrink-0 text-muted-foreground" />
					<Input
						aria-label="Any emoji"
						placeholder="Any emoji"
						maxLength={16}
						value={typed}
						onChange={(event) => {
							const next = event.target.value.trim();
							setTyped(event.target.value);
							if (isEmoji(next)) onChange(emojiSticker(next));
						}}
						className="min-w-0 flex-1"
					/>
				</div>
			</div>
			<input
				ref={file}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/gif"
				className="sr-only"
				tabIndex={-1}
				aria-hidden
				onChange={(event) => {
					void upload(event.target.files?.[0]);
					event.target.value = "";
				}}
			/>
			{typed.trim() !== "" && !isEmoji(typed.trim()) && (
				<p className="type-caption text-muted-foreground">One emoji, like 🏖️</p>
			)}
		</div>
	);
}
