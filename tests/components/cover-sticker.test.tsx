import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CoverSticker } from "@/components/cover-sticker";
import { COMMON_STICKERS, emojiSticker } from "@/lib/cover-stickers";

function render(emoji: string) {
	return renderToStaticMarkup(<CoverSticker sticker={emojiSticker(emoji)} fallback="new" size="3rem" />);
}

test("each common sticker is a distinct hand drawing independent of device emoji fonts", () => {
	const drawings = COMMON_STICKERS.map(render);
	expect(new Set(drawings).size).toBe(COMMON_STICKERS.length);
	for (const svg of drawings) {
		expect(svg).toContain("<path");
		expect(svg).not.toContain("<text");
	}
});

test("a custom emoji sits on an illustrated palm", () => {
	const svg = render("🦊");
	expect(svg).toContain("🦊");
	expect(svg).toContain("<path");
});
