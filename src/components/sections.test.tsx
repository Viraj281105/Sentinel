import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SegmentedBar } from "./charts";
import { InfoTip, Panel, SectionTabs } from "./ui";

describe("InfoTip", () => {
  it("describes its button with the text, and shows it on hover until Escape", async () => {
    render(<InfoTip label="About drives">Figures use Explorer's units.</InfoTip>);
    const button = screen.getByRole("button", { name: "About drives" });
    expect(button).toHaveAccessibleDescription("Figures use Explorer's units.");
    await userEvent.hover(button);
    // The floating copy is decoration; the description above is what assistive technology reads.
    expect(screen.getAllByText("Figures use Explorer's units.")).toHaveLength(2);
    await userEvent.keyboard("{Escape}");
    expect(screen.getAllByText("Figures use Explorer's units.")).toHaveLength(1);
  });

  it("keeps a panel's description out of its heading's name", () => {
    render(
      <Panel title="Largest files" description="The 25 largest.">
        <p>body</p>
      </Panel>,
    );
    expect(screen.getByRole("heading", { name: "Largest files" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About Largest files" })).toHaveAccessibleDescription("The 25 largest.");
  });
});

describe("SectionTabs", () => {
  const sections = [
    { id: "a", label: "First", render: () => <p>first body</p> },
    { id: "b", label: "Second", badge: 3, render: () => <p>second body</p> },
  ];

  it("renders only the chosen tab, wired as a tab panel, and remembers it", async () => {
    const { unmount } = render(<SectionTabs id="t" label="Views" sections={sections} />);
    expect(screen.getByText("first body")).toBeInTheDocument();
    expect(screen.queryByText("second body")).not.toBeInTheDocument();

    const second = screen.getByRole("tab", { name: /^Second/ });
    await userEvent.click(second);
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent("second body");
    expect(panel).toHaveAccessibleName(/^Second/);
    expect(second).toHaveAttribute("aria-controls", panel.id);

    unmount();
    render(<SectionTabs id="t" label="Views" sections={sections} />);
    expect(screen.getByText("second body")).toBeInTheDocument();
  });

  it("moves with the arrow keys", async () => {
    render(<SectionTabs id="keys" label="Views" sections={sections} />);
    await userEvent.click(screen.getByRole("tab", { name: "First" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: /^Second/ })).toHaveFocus();
    expect(screen.getByText("second body")).toBeInTheDocument();
  });
});

describe("SegmentedBar", () => {
  it("names every part with its size, and draws nothing for an empty whole", () => {
    const { container, rerender } = render(
      <SegmentedBar
        label="Space"
        parts={[
          { label: "Caches", bytes: 3 * 1024 ** 3, fill: "bg-series-1" },
          { label: "Other", bytes: 1024 ** 3, fill: "bg-neutral" },
        ]}
      />,
    );
    expect(screen.getByRole("img", { name: "Space: Caches 3.00 GB, Other 1.00 GB" })).toBeInTheDocument();
    expect(screen.getByTitle("Caches: 3.00 GB (75.0%)")).toBeInTheDocument();
    rerender(<SegmentedBar label="Space" parts={[{ label: "None", bytes: 0, fill: "bg-neutral" }]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
