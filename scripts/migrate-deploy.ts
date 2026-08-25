import { spawnSync } from "node:child_process";

const directUrl = process.env.DIRECT_URL?.trim();
if (directUrl) process.env.DATABASE_URL = directUrl;

const command = process.platform === "win32" ? "prisma.cmd" : "prisma";
const result = spawnSync(command, ["migrate", "deploy", "--schema", "prisma/schema.prisma"], { stdio: "inherit", env: process.env, shell: process.platform === "win32" });

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
