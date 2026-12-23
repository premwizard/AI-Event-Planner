import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AmountField } from "@/components/amount-field";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";

describe("TextField", () => {
  it("is named, and described by its hint and its error", () => {
    render(<TextField label="Email" hideLabel hint="Work email" error="Enter your email" />);
    const field = screen.getByRole("textbox", { name: "Email" });
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription("Work email Enter your email");
  });

  it("keeps a description the screen already gave it", () => {
    render(
      <>
        <p id="basis">Chosen quote</p>
        <TextField label="Venue" aria-describedby="basis" />
      </>,
    );
    const field = screen.getByRole("textbox", { name: "Venue" });
    expect(field).toHaveAccessibleDescription("Chosen quote");
    expect(field).toBeValid();
  });
});

describe("SelectField", () => {
  it("starts unanswered and is changed from the keyboard", async () => {
    const onChange = vi.fn();
    render(
      <SelectField
        label="Currency"
        placeholder="Choose"
        defaultValue=""
        onChange={(event) => onChange(event.target.value)}
        options={[
          { value: "GBP", label: "British pound" },
          { value: "INR", label: "Indian rupee" },
        ]}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Currency" });
    expect(select).toHaveDisplayValue("Choose");
    await userEvent.tab();
    expect(select).toHaveFocus();
    await userEvent.selectOptions(select, "INR");
    expect(onChange).toHaveBeenCalledWith("INR");
  });
});

describe("AmountField", () => {
  function setUp(start = "") {
    const onChange = vi.fn();
    function Example() {
      const [text, setText] = useState(start);
      return (
        <AmountField
          label="Venue cost"
          value={text}
          onChange={(next, amount) => {
            setText(next);
            onChange(next, amount);
          }}
        />
      );
    }
    render(<Example />);
    return { onChange, field: screen.getByRole("textbox", { name: "Venue cost" }) };
  }

  it("reports the amount on every key and tidies it when left", async () => {
    const { onChange, field } = setUp();
    await userEvent.type(field, "1,45,000");
    expect(onChange).toHaveBeenLastCalledWith("1,45,000", "145000.00");
    await userEvent.tab();
    expect(field).toHaveValue("145,000");
  });

  it("asks about an unreadable amount only after typing stops, and keeps the text", async () => {
    const { onChange, field } = setUp();
    await userEvent.type(field, "4.800");
    expect(onChange).toHaveBeenLastCalledWith("4.800", null);
    expect(field).toBeValid();
    await userEvent.tab();
    expect(field).toBeInvalid();
    expect(field).toHaveValue("4.800");
    expect(field).toHaveAccessibleDescription("Enter an amount like 4,800");
  });

  it("does not count passing through a field as typing in it", async () => {
    const { onChange, field } = setUp("4,800");
    await userEvent.click(field);
    await userEvent.tab();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("allows a blank field", async () => {
    const { field } = setUp();
    await userEvent.click(field);
    await userEvent.tab();
    expect(field).toBeValid();
  });
});
