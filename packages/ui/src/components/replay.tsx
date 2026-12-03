"use client";

import type {
	ButtonHTMLAttributes,
	InputHTMLAttributes,
	ReactNode,
} from "react";
import { useId } from "react";

export function ReplayButton({
	variant = "secondary",
	className = "",
	type = "button",
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
	variant?: "primary" | "secondary" | "danger" | "ghost";
}) {
	return (
		<button
			type={type}
			className={`rp-button rp-button--${variant} ${className}`}
			{...props}
		/>
	);
}

export function ReplayInput({
	label,
	hint,
	id,
	...props
}: InputHTMLAttributes<HTMLInputElement> & {
	label: string;
	hint?: string;
}) {
	const generatedId = useId();
	const inputId = id ?? generatedId;
	return (
		<div className="rp-field">
			<label htmlFor={inputId}>{label}</label>
			<input
				className="rp-input"
				id={inputId}
				aria-describedby={hint ? `${inputId}-hint` : undefined}
				{...props}
			/>
			{hint && (
				<p id={`${inputId}-hint`} className="rp-muted">
					{hint}
				</p>
			)}
		</div>
	);
}

export function ReplayBadge({
	children,
	tone = "neutral",
}: {
	children: ReactNode;
	tone?: "neutral" | "blue" | "green" | "red";
}) {
	return <span className={`rp-badge rp-badge--${tone}`}>{children}</span>;
}

export function ReplayEmpty({
	icon,
	title,
	children,
}: {
	icon: ReactNode;
	title: string;
	children: ReactNode;
}) {
	return (
		<div className="rp-empty">
			<div className="rp-empty-icon" aria-hidden="true">
				{icon}
			</div>
			<h2>{title}</h2>
			<div className="rp-muted">{children}</div>
		</div>
	);
}

// Native radios provide arrow-key navigation without a custom tab focus model.
export function ReplayViewTabs<T extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: T;
	options: readonly { value: T; label: string }[];
	onChange: (value: T) => void;
}) {
	const name = useId();
	return (
		<fieldset className="rp-tabs">
			<legend className="rp-sr-only">{label}</legend>
			{options.map((option) => (
				<label key={option.value} className="rp-tab">
					<input
						type="radio"
						name={name}
						value={option.value}
						checked={value === option.value}
						onChange={() => onChange(option.value)}
					/>
					<span>{option.label}</span>
				</label>
			))}
		</fieldset>
	);
}
