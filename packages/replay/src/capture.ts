import { writeFile } from "node:fs/promises";
import path from "node:path";
import pixelmatch from "pixelmatch";
import { chromium, type Page } from "playwright";
import { PNG } from "pngjs";
import type { ReplayAction, ReplayConfig } from "./config.ts";
import { minimalEnvironment } from "./processes.ts";
import type { AssertionResult, JourneyResult } from "./types.ts";

async function perform(
	page: Page,
	action: ReplayAction,
	origin: string,
): Promise<void> {
	switch (action.type) {
		case "goto":
			await page.goto(new URL(action.path, origin).href, { waitUntil: "load" });
			break;
		case "fill":
			await page.getByTestId(action.testId).fill(action.value);
			break;
		case "click":
			await page.getByTestId(action.testId).click();
			break;
		case "select":
			await page.getByTestId(action.testId).selectOption(action.value);
			break;
		case "check":
			await page.getByTestId(action.testId).check();
			break;
		case "uncheck":
			await page.getByTestId(action.testId).uncheck();
			break;
		case "waitFor": {
			const escaped = action.equals.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			await page
				.getByTestId(action.testId)
				.filter({
					hasText: new RegExp(`^\\s*${escaped}\\s*$`),
				})
				.waitFor({ state: "visible" });
			break;
		}
	}
}

async function actual(
	page: Page,
	testId: string,
): Promise<{ value: string; present: boolean }> {
	const locator = page.getByTestId(testId);
	// Assertions observe the state after actions. Async flows should first use
	// a waitFor action targeting a shared completion signal on both revisions.
	try {
		await locator.first().waitFor({ state: "attached", timeout: 5_000 });
	} catch (error) {
		if ((await locator.count()) === 0)
			return { value: "<missing>", present: false };
		throw error;
	}
	const count = await locator.count();
	if (count !== 1)
		return { value: `<${count} matching elements>`, present: false };
	if (!(await locator.isVisible()))
		return { value: "<hidden>", present: false };
	return { value: (await locator.textContent())?.trim() ?? "", present: true };
}

function classify(
	base: boolean,
	head: boolean,
): AssertionResult["classification"] {
	if (base && head) return "pass";
	if (base) return "regression";
	if (head) return "improvement";
	return "existing-failure";
}

export async function capture(
	root: string,
	config: ReplayConfig,
	baseUrl: string,
	headUrl: string,
	checkStopped: () => Promise<void>,
): Promise<JourneyResult[]> {
	const browser = await chromium.launch({ env: minimalEnvironment(root) });
	const journeys: JourneyResult[] = [];
	try {
		for (const [journeyIndex, journey] of config.journeys.entries()) {
			await checkStopped();
			const baseContext = await browser.newContext({
				viewport: config.viewport,
				deviceScaleFactor: 1,
			});
			const headContext = await browser.newContext({
				viewport: config.viewport,
				deviceScaleFactor: 1,
			});
			try {
				const base = await baseContext.newPage();
				const head = await headContext.newPage();
				// Playwright defaults to 30 seconds; set explicitly for repeatable failure diagnostics.
				for (const page of [base, head]) {
					page.setDefaultTimeout(30_000);
					page.setDefaultNavigationTimeout(30_000);
				}
				const steps: JourneyResult["steps"] = [];
				for (const [stepIndex, step] of journey.steps.entries()) {
					await checkStopped();
					try {
						for (const action of step.actions) {
							await checkStopped();
							await perform(base, action, baseUrl);
							await checkStopped();
							await perform(head, action, headUrl);
						}
						const assertions: AssertionResult[] = [];
						for (const assertion of step.assertions) {
							await checkStopped();
							const baseActual = await actual(base, assertion.testId);
							const headActual = await actual(head, assertion.testId);
							const basePassed =
								baseActual.present && baseActual.value === assertion.equals;
							const headPassed =
								headActual.present && headActual.value === assertion.equals;
							assertions.push({
								testId: assertion.testId,
								expected: assertion.equals,
								baseActual: baseActual.value,
								headActual: headActual.value,
								basePassed,
								headPassed,
								classification: classify(basePassed, headPassed),
							});
						}
						const prefix = `journey-${journeyIndex}-step-${stepIndex}`;
						const baseScreenshot = `${prefix}-base.png`;
						const headScreenshot = `${prefix}-head.png`;
						const diffScreenshot = `${prefix}-diff.png`;
						const [baseBytes, headBytes] = await Promise.all([
							base.screenshot({ animations: "disabled" }),
							head.screenshot({ animations: "disabled" }),
						]);
						const basePng = PNG.sync.read(baseBytes);
						const headPng = PNG.sync.read(headBytes);
						if (
							basePng.width !== headPng.width ||
							basePng.height !== headPng.height
						)
							throw new Error("Screenshot dimensions differ");
						const diff = new PNG({
							width: basePng.width,
							height: basePng.height,
						});
						// pixelmatch's standard 0.1 perceptual threshold excludes imperceptible rendering noise.
						const changedPixels = pixelmatch(
							basePng.data,
							headPng.data,
							diff.data,
							diff.width,
							diff.height,
							{ threshold: 0.1 },
						);
						await Promise.all([
							writeFile(
								path.join(root, "artifacts", baseScreenshot),
								baseBytes,
							),
							writeFile(
								path.join(root, "artifacts", headScreenshot),
								headBytes,
							),
							writeFile(
								path.join(root, "artifacts", diffScreenshot),
								PNG.sync.write(diff),
							),
						]);
						steps.push({
							id: step.id,
							name: step.name,
							baseScreenshot,
							headScreenshot,
							diffScreenshot,
							changedPixels,
							totalPixels: diff.width * diff.height,
							assertions,
						});
					} catch (error) {
						throw new Error(
							`Capture failed in journey "${journey.id}", step "${step.id}": ${error instanceof Error ? error.message : String(error)}`,
							{ cause: error },
						);
					}
				}
				journeys.push({ id: journey.id, name: journey.name, steps });
			} finally {
				await Promise.all([baseContext.close(), headContext.close()]);
			}
		}
		return journeys;
	} finally {
		await browser.close();
	}
}
