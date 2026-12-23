import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { CheckedForm } from "@/components/checked-form";
import { TextField } from "@/components/text-field";

function Example() {
  const [attempt, setAttempt] = useState(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const [name, setName] = useState("");
  return (
    <CheckedForm
      attempt={attempt}
      serverError={serverError}
      onSubmit={() => (name ? setServerError("Taken") : setAttempt(attempt + 1))}
    >
      <TextField
        label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={serverError ?? (attempt && !name ? "Enter a name" : undefined)}
      />
      <button type="submit">Save</button>
    </CheckedForm>
  );
}
const liveRegion = () => document.querySelector("[aria-live]");
const field = () => screen.getByRole("textbox", { name: "Name" });

describe("CheckedForm", () => {
  it("moves to the field with its error already in place", async () => {
    render(<Example />);
    let heard = "";
    field().addEventListener("focus", () => {
      const id = field().getAttribute("aria-describedby");
      heard = (id && document.getElementById(id)?.textContent) || "";
    });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(field()).toHaveFocus();
    expect(heard).toBe("Enter a name");
    // Focus reads the error out, so saying it again would only repeat it.
    expect(liveRegion()).toBeEmptyDOMElement();
  });

  it("says the error when the field already had focus", async () => {
    render(<Example />);
    await userEvent.type(field(), "{Enter}");
    expect(field()).toHaveFocus();
    expect(liveRegion()).toHaveTextContent("Enter a name");
  });

  it("does the same for an error from the server", async () => {
    render(<Example />);
    await userEvent.type(field(), "Juniper");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(field()).toHaveFocus();
    expect(field()).toHaveAccessibleDescription("Taken");
  });
});
