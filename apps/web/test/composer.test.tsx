// @vitest-environment jsdom-web
/** Composer (src/components/Composer.tsx): the input clears only when the message was accepted. */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/components/Composer.js";

afterEach(cleanup);

/**
 * The message input.
 * @returns The input element.
 */
function input(): HTMLInputElement {
  return screen.getByRole("textbox", { name: "Message to the patient" }) as HTMLInputElement;
}

describe("Composer", () => {
  it("sends the trimmed text and clears the input when it is accepted", async () => {
    const onSend = vi.fn(() => true);
    render(<Composer disabled={false} onSend={onSend} />);
    await userEvent.type(input(), "  Do you smoke? ");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith("Do you smoke?");
    expect(input().value).toBe("");
  });

  it("keeps the text when the message is not accepted", async () => {
    const onSend = vi.fn(() => false);
    render(<Composer disabled={false} onSend={onSend} />);
    await userEvent.type(input(), "Do you smoke?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(input().value).toBe("Do you smoke?");
  });
});
