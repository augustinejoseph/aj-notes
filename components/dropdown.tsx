"use client";
import {
  Children,
  useState,
  isValidElement,
  type ComponentProps,
  type ReactNode,
} from "react";
import { MantineProvider, Select } from "@mantine/core";
import "@mantine/core/styles.css";

type Props = Omit<ComponentProps<"select">, "ref"> & {
  action?: { label: string; onClick: () => void };
};
export function Dropdown({
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  action,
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
  const [chosen, setChosen] = useState<string | null>(() =>
    String(defaultValue ?? data[0]?.value ?? ""),
  );
  return (
    <MantineProvider>
      <Select
        id={props.id}
        name={props.name}
        required={props.required}
        form={props.form}
        className={props.className}
        role="combobox"
        aria-label={props["aria-label"] || "Choose an option"}
        data={
          action ? [{ value: "__action", label: action.label }, ...data] : data
        }
        renderOption={({ option }) =>
          option.value === "__action" ? (
            <span className="dropdown-add-action">{option.label}</span>
          ) : (
            option.label
          )
        }
        value={value === undefined ? chosen : String(value)}
        disabled={disabled}
        allowDeselect={false}
        checkIconPosition="right"
        comboboxProps={{ withinPortal: false }}
        onChange={(next) => {
          if (next === "__action" && action) {
            action.onClick();
            return;
          }
          if (next !== null) {
            setChosen(next);
            onChange?.({
              target: { value: next },
            } as React.ChangeEvent<HTMLSelectElement>);
          }
        }}
      />
    </MantineProvider>
  );
}
