import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Ring, TrendChart } from "./charts";

const GB = 1024 ** 3;
const day = (d: number) => Date.UTC(2026, 10, d, 12);

describe("Ring", () => {
  it("is a meter whose arc covers exactly the given share", () => {
    render(
      <Ring percent={92.5} label="C: used space" valueText="93% used">
        93%
      </Ring>,
    );
    const meter = screen.getByRole("meter", { name: "C: used space" });
    expect(meter).toHaveAttribute("aria-valuenow", "93");
    expect(meter).toHaveAttribute("aria-valuetext", "93% used");
    expect(meter.querySelector("[data-arc]")).toHaveAttribute("stroke-dasharray", "92.5 100");
  });

  it("draws no arc at all for an empty share (a round cap would show a dot)", () => {
    render(
      <Ring percent={0} label="E: used space" valueText="0% used">
        0%
      </Ring>,
    );
    expect(screen.getByRole("meter").querySelector("[data-arc]")).toBeNull();
  });
});

describe("TrendChart", () => {
  const points = [
    { x: day(1), y: 40 * GB },
    { x: day(2), y: 35 * GB },
    { x: day(9), y: 30 * GB },
  ];

  it("labels its scale, says it does not start at zero, and offers the readings as a table", async () => {
    render(<TrendChart points={points} label="Free space on C:" />);
    expect(screen.getByRole("img", { name: /Free space on C:.*3 readings/ })).toBeInTheDocument();
    expect(screen.getByTestId("scale-top")).toHaveTextContent("40.0 GB");
    expect(screen.getByTestId("scale-bottom")).toHaveTextContent("30.0 GB");
    expect(screen.getByText(/scale does not start at zero/i)).toBeInTheDocument();
    await userEvent.click(screen.getByText("Show the readings"));
    expect(screen.getAllByRole("row")).toHaveLength(4);
    expect(screen.getByRole("cell", { name: "35.0 GB" })).toBeInTheDocument();
  });

  it("reads out one point at a time from the keyboard, newest first", async () => {
    render(<TrendChart points={points} label="Free space on C:" />);
    await userEvent.tab();
    expect(screen.getByRole("status")).toHaveTextContent("30.0 GB");
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("status")).toHaveTextContent("35.0 GB");
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("status")).toHaveTextContent("40.0 GB");
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("status")).toHaveTextContent("40.0 GB");
  });

  it("keeps the keyboard's read-out when the pointer wanders off the chart", async () => {
    render(<TrendChart points={points} label="Free space on C:" />);
    await userEvent.tab();
    await userEvent.keyboard("{ArrowLeft}");
    fireEvent.pointerLeave(screen.getByRole("img"));
    expect(screen.getByRole("status")).toHaveTextContent("35.0 GB");
  });

  it("draws nothing from fewer than two readings", () => {
    const { container } = render(<TrendChart points={points.slice(0, 1)} label="Free space on C:" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("states one value, not a range, when nothing changed", () => {
    render(<TrendChart points={points.map((p) => ({ ...p, y: GB }))} label="Free space on C:" />);
    expect(screen.getByTestId("scale-top")).toHaveTextContent("1.00 GB");
    expect(screen.queryByTestId("scale-bottom")).not.toBeInTheDocument();
  });
});
