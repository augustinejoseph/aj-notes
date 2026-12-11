"use client";
import {
  Children,
  isValidElement,
  type ComponentProps,
  type ReactNode,
} from "react";
import { MantineProvider, Select } from "@mantine/core";
import "@mantine/core/styles.css";

type Props = Omit<ComponentProps<"select">, "ref">;
export function Dropdown({
  children,
  value,
  onChange,
  disabled,
  ...props
}: Props) {
  const data = Children.toArray(children)
    .filter(isValidElement)
    .map((child) => {
      const option = child.props as { value: string; children: ReactNode };
      return {
        value: String(option.value),
        label: Children.toArray(option.children).join(""),
      };
    });
  return (
    <MantineProvider>
      <Select
        role="combobox"
        aria-label={props["aria-label"] || "Choose an option"}
        data={data}
        value={String(value ?? "")}
        disabled={disabled}
        allowDeselect={false}
        checkIconPosition="right"
        comboboxProps={{ withinPortal: false }}
        onChange={(next) => {
          if (next !== null)
            onChange?.({
              target: { value: next },
            } as React.ChangeEvent<HTMLSelectElement>);
        }}
      />
    </MantineProvider>
  );
}
