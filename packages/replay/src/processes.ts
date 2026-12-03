import { execFile, spawn } from "node:child_process";
import {
	lstat,
	open,
	readdir,
	readFile,
	readlink,
	rm,
	writeFile,
} from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { atomicJson, processIdentity } from "./storage.ts";

export interface ServerRecord {
	pid: number;
	identity: string;
	port: number;
	side: "base" | "head";
}
const execFileAsync = promisify(execFile);

export function minimalEnvironment(
	root: string,
): Record<string, string> & { NODE_ENV: "production" } {
	return {
		PATH: process.env.PATH || "/usr/bin:/bin",
		HOME: root,
		TMPDIR: root,
		NODE_ENV: "production",
		LANG: "C.UTF-8",
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_CONFIG_GLOBAL: "/dev/null",
		GIT_TERMINAL_PROMPT: "0",
		GIT_ALLOW_PROTOCOL: "https",
	};
}

export async function git(root: string, args: string[]): Promise<void> {
	try {
		await execFileAsync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
			cwd: root,
			env: minimalEnvironment(root),
			timeout: 120_000, // Bound an unresponsive remote fetch to two minutes.
			maxBuffer: 1024 * 1024, // Git output is diagnostic only.
		});
	} catch (error) {
		throw new Error(
			`Git ${args[0]} failed: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

export async function readServers(root: string): Promise<ServerRecord[]> {
	try {
		const parsed: unknown = JSON.parse(
			await readFile(path.join(root, "servers.json"), "utf8"),
		);
		if (
			!Array.isArray(parsed) ||
			!parsed.every(
				(item) =>
					item &&
					Number.isSafeInteger(item.pid) &&
					item.pid > 1 &&
					typeof item.identity === "string" &&
					/^[0-9a-f-]+:\d+$/.test(item.identity) &&
					(item.side === "base" || item.side === "head") &&
					Number.isInteger(item.port),
			)
		) {
			throw new Error("Invalid server registry");
		}
		return parsed as ServerRecord[];
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}

// The supervisor waits for a persisted PID record before it starts repository code.
// If the worker dies in that window, it exits rather than leaving an untracked server.
// Check every 100ms for up to 30s (300 checks), allowing a slow registry write.
// On shutdown, retain the group leader up to 10s so descendant cleanup is safe.
const supervisor = `
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const [marker, exitFile, commandJson] = process.argv.slice(1);
let stopping = false;
process.on("SIGTERM", () => { stopping = true; setTimeout(() => process.exit(0), 10000); });
let checks = 0;
const timer = setInterval(() => {
  if (fs.existsSync(marker)) {
    clearInterval(timer);
    if (stopping) return;
    const [command, ...args] = JSON.parse(commandJson);
    const child = spawn(command, args, { stdio: "inherit", env: process.env, shell: false });
    const recordExit = message => { console.error(message); fs.writeFileSync(exitFile, message); };
    child.on("error", error => recordExit(String(error)));
    child.on("exit", (code, signal) => recordExit("Server exited: code=" + code + " signal=" + signal));
    // Keep the process-group leader alive after an app crash so cleanup can still
    // safely terminate descendants that outlived their parent.
    setInterval(() => {}, 1000);
  } else if (++checks >= 300) { clearInterval(timer); process.exit(1); }
}, 100);
`;

export async function startServer(
	root: string,
	side: "base" | "head",
	command: string[],
	port: number,
): Promise<ServerRecord> {
	const marker = path.join(root, `${side}.start`);
	const exitFile = path.join(root, `${side}.exit`);
	const log = await open(path.join(root, `${side}.log`), "a", 0o600);
	const child = spawn(
		process.execPath,
		["-e", supervisor, marker, exitFile, JSON.stringify(command)],
		{
			cwd: path.join(root, side),
			env: {
				...minimalEnvironment(root),
				HOST: "127.0.0.1",
				PORT: String(port),
				NODE_ENV: "production",
			},
			detached: true,
			stdio: ["ignore", log.fd, log.fd],
		},
	);
	try {
		await new Promise<void>((resolve, reject) => {
			child.once("spawn", resolve);
			child.once("error", reject);
		});
	} finally {
		await log.close();
	}
	child.unref();
	if (!child.pid) throw new Error(`Could not start ${side} server`);
	const identity = await processIdentity(child.pid);
	if (!identity) throw new Error(`Could not identify ${side} server process`);
	const record: ServerRecord = { pid: child.pid, identity, port, side };
	try {
		const records = await readServers(root);
		await atomicJson(path.join(root, "servers.json"), [...records, record]);
		await writeFile(marker, "", { flag: "wx" });
		return record;
	} catch (error) {
		if ((await processIdentity(record.pid)) === record.identity)
			process.kill(-record.pid, "SIGKILL");
		throw error;
	}
}

export async function serverIsRunning(
	root: string,
	record: ServerRecord,
): Promise<boolean> {
	if ((await processIdentity(record.pid)) !== record.identity) return false;
	try {
		await lstat(path.join(root, `${record.side}.exit`));
		return false;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
		throw error;
	}
}

export async function serverOwnsLoopbackPort(
	record: ServerRecord,
): Promise<boolean> {
	const tcp = await readFile("/proc/net/tcp", "utf8");
	const port = record.port.toString(16).toUpperCase().padStart(4, "0");
	const inodes = new Set<string>();
	for (const line of tcp.split("\n").slice(1)) {
		const fields = line.trim().split(/\s+/);
		const [address, localPort] = (fields[1] ?? "").split(":");
		if (localPort !== port || fields[3] !== "0A") continue;
		if (address !== "0100007F")
			throw new Error(
				`${record.side} server must bind only 127.0.0.1:${record.port}; configure the app to honor HOST`,
			);
		if (fields[9]) inodes.add(fields[9]);
	}
	if (!inodes.size) return false;
	for (const pid of await readdir("/proc")) {
		if (!/^\d+$/.test(pid)) continue;
		try {
			const stat = await readFile(`/proc/${pid}/stat`, "utf8");
			const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
			if (Number(fields[2]) !== record.pid) continue;
			const fdDirectory = `/proc/${pid}/fd`;
			for (const fd of await readdir(fdDirectory)) {
				const target = await readlink(`${fdDirectory}/${fd}`).catch(
					(error: unknown) => {
						if (
							["ENOENT", "EACCES"].includes(
								(error as NodeJS.ErrnoException).code ?? "",
							)
						)
							return "";
						throw error;
					},
				);
				if (target.startsWith("socket:[") && inodes.has(target.slice(8, -1)))
					return true;
			}
		} catch (error) {
			// A process can exit while /proc is scanned.
			if (
				!["ENOENT", "EACCES", "ESRCH"].includes(
					(error as NodeJS.ErrnoException).code ?? "",
				)
			)
				throw error;
		}
	}
	return false;
}

export async function stopServers(root: string): Promise<void> {
	const records = await readServers(root);
	for (const record of records) {
		if ((await processIdentity(record.pid)) !== record.identity) continue;
		try {
			process.kill(-record.pid, "SIGTERM");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
	// Give servers one second to release resources before forcing their process groups down.
	if (records.length)
		await new Promise((resolve) => setTimeout(resolve, 1_000));
	for (const record of records) {
		if ((await processIdentity(record.pid)) !== record.identity) continue;
		try {
			process.kill(-record.pid, "SIGKILL");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
	await atomicJson(path.join(root, "servers.json"), []);
}

export async function cleanup(root: string): Promise<void> {
	await stopServers(root);
	for (const name of [
		"base",
		"head",
		"repo.git",
		"base.start",
		"head.start",
		"base.exit",
		"head.exit",
	]) {
		await rm(path.join(root, name), { recursive: true, force: true });
	}
}
