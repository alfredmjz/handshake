import type { CSSProperties } from "react";

import { Hand, type HandKind } from "@/components/art/hand";
import { CoverSticker } from "@/components/cover-sticker";
import { coverHsl, type CoverKey } from "@/lib/cover-colors";
import { cn } from "@/lib/utils";

type BookCoverProps = {
	name: string;
	// The group's note, a second line under the name.
	note?: string | null;
	kind: HandKind;
	// The group's sticker; null shows the hand of its kind.
	sticker?: string | null;
	cover: CoverKey;
	className?: string;
};

// Cover details scale with the book in both the editor and the shelf.
export function BookCover({ name, note, kind, sticker, cover, className }: BookCoverProps) {
	return (
		<div className={cn("relative aspect-5/6 w-full", className)}>
			<div aria-hidden className="book-pages absolute inset-x-0 bottom-0 top-1 rounded-book" />
			<div
				className="book-face absolute inset-x-0 top-0 bottom-1.5 overflow-hidden rounded-book bg-[hsl(var(--cover))] transition-colors duration-settle ease-out @container"
				style={{ "--cover": coverHsl(cover) } as CSSProperties}
			>
				<span aria-hidden className="book-binding absolute inset-y-0 left-0 w-[10%]" />

				<CoverSticker
					sticker={sticker}
					fallback={kind}
					size={note ? "54cqi" : "62cqi"}
					className="absolute left-[54%] top-[5cqi] -translate-x-1/2"
				/>
				<span className="book-label absolute left-[16%] right-[8%] bottom-[8%] flex flex-col gap-0.5 rounded-sm bg-paper px-[5%] py-[4%] text-ink">
					<span className="type-cover line-clamp-2 wrap-break-word">{name}</span>
					{note && <span className="type-label line-clamp-1 wrap-break-word text-muted-foreground">{note}</span>}
				</span>
			</div>
		</div>
	);
}

// The dashed empty cover that starts a new group.
export function NewBookButton({
	label,
	onClick,
	className,
}: {
	label: string;
	onClick: () => void;
	className?: string;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				"type-hand flex aspect-5/6 w-full flex-col items-center justify-center gap-1 rounded-book border-2 border-dashed border-ink/35 bg-paper/60 transition-colors hover:border-ink/60 hover:bg-raised",
				className
			)}
		>
			<Hand kind="new" size={96} />
			{label}
		</button>
	);
}
