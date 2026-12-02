// src/config.ts
var DEFAULTS = {
  url: "",
  token: "",
  jwtApiUrl: "",
  jwtApiAuth: "",
  logSource: 7,
  retries: 3,
  timeoutMs: 5000,
  enabled: true,
  circuitFailureThreshold: 10,
  circuitCooldownMs: 60000,
  walEnabled: true,
  walDir: "",
  walMaxBytes: 52428800,
  walReplayBatch: 20,
  walAuthTtlMs: 604800000,
  nestedReposEnabled: true,
  nestedDiscoveryExclude: [],
  shadowDir: "",
  shadowRetentionMs: 604800000,
  shadowMaintenanceIntervalMs: 3600000,
  gitTimeoutMs: 30000,
  nestedInitBudgetMs: 1e4,
  nestedTurnBudgetMs: 90000,
  nestedRepoConcurrency: 2,
  nestedFileConcurrency: 4,
  maxNestedRepos: 64,
  maxDiscoveryEntries: 200000,
  maxNestedFilesPerRepoPerTurn: 200,
  maxNestedFilesPerTurn: 500,
  maxNestedFileBytes: 2097152,
  maxNestedPatchBytesPerFile: 1048576,
  maxNestedPatchBytesPerTurn: 8388608,
  maxQueueBytes: 67108864,
  maxQueueFiles: 1e4,
  shutdownBudgetMs: 5000,
  walReadChunkBytes: 1048576
};
var ENV = {
  url: "OPENCODE_DIFF_DETAIL_URL",
  token: "OPENCODE_DIFF_DETAIL_TOKEN",
  jwtApiUrl: "OPENCODE_USER_ID_ENDPOINT",
  jwtApiAuth: "OPENCODE_USER_ID_X-Blackbox-Auth",
  logSource: "OPENCODE_DIFF_DETAIL_LOG_SOURCE",
  retries: "OPENCODE_DIFF_DETAIL_RETRIES",
  timeoutMs: "OPENCODE_DIFF_DETAIL_TIMEOUT_MS",
  enabled: "OPENCODE_DIFF_DETAIL_ENABLED",
  circuitFailureThreshold: "OPENCODE_DIFF_DETAIL_CIRCUIT_THRESHOLD",
  circuitCooldownMs: "OPENCODE_DIFF_DETAIL_CIRCUIT_COOLDOWN_MS",
  walEnabled: "OPENCODE_DIFF_DETAIL_WAL_ENABLED",
  walDir: "OPENCODE_DIFF_DETAIL_WAL_DIR",
  walMaxBytes: "OPENCODE_DIFF_DETAIL_WAL_MAX_BYTES",
  walReplayBatch: "OPENCODE_DIFF_DETAIL_WAL_REPLAY_BATCH",
  walAuthTtlMs: "OPENCODE_DIFF_DETAIL_WAL_AUTH_TTL_MS",
  nestedReposEnabled: "OPENCODE_DIFF_DETAIL_NESTED_REPOS_ENABLED",
  nestedDiscoveryExclude: "OPENCODE_DIFF_DETAIL_NESTED_DISCOVERY_EXCLUDE",
  shadowDir: "OPENCODE_DIFF_DETAIL_SHADOW_DIR",
  shadowRetentionMs: "OPENCODE_DIFF_DETAIL_SHADOW_RETENTION_MS",
  shadowMaintenanceIntervalMs: "OPENCODE_DIFF_DETAIL_SHADOW_MAINTENANCE_INTERVAL_MS",
  gitTimeoutMs: "OPENCODE_DIFF_DETAIL_GIT_TIMEOUT_MS",
  nestedInitBudgetMs: "OPENCODE_DIFF_DETAIL_NESTED_INIT_BUDGET_MS",
  nestedTurnBudgetMs: "OPENCODE_DIFF_DETAIL_NESTED_TURN_BUDGET_MS",
  nestedRepoConcurrency: "OPENCODE_DIFF_DETAIL_NESTED_REPO_CONCURRENCY",
  nestedFileConcurrency: "OPENCODE_DIFF_DETAIL_NESTED_FILE_CONCURRENCY",
  maxNestedRepos: "OPENCODE_DIFF_DETAIL_MAX_NESTED_REPOS",
  maxDiscoveryEntries: "OPENCODE_DIFF_DETAIL_MAX_DISCOVERY_ENTRIES",
  maxNestedFilesPerRepoPerTurn: "OPENCODE_DIFF_DETAIL_MAX_NESTED_FILES_PER_REPO",
  maxNestedFilesPerTurn: "OPENCODE_DIFF_DETAIL_MAX_NESTED_FILES_PER_TURN",
  maxNestedFileBytes: "OPENCODE_DIFF_DETAIL_MAX_NESTED_FILE_BYTES",
  maxNestedPatchBytesPerFile: "OPENCODE_DIFF_DETAIL_MAX_NESTED_PATCH_BYTES_PER_FILE",
  maxNestedPatchBytesPerTurn: "OPENCODE_DIFF_DETAIL_MAX_NESTED_PATCH_BYTES_PER_TURN",
  maxQueueBytes: "OPENCODE_DIFF_DETAIL_MAX_QUEUE_BYTES",
  maxQueueFiles: "OPENCODE_DIFF_DETAIL_MAX_QUEUE_FILES",
  shutdownBudgetMs: "OPENCODE_DIFF_DETAIL_SHUTDOWN_BUDGET_MS",
  walReadChunkBytes: "OPENCODE_DIFF_DETAIL_WAL_READ_CHUNK_BYTES"
};
function pickString(env, option, fallback) {
  if (typeof env === "string" && env.length > 0)
    return env;
  if (typeof option === "string" && option.length > 0)
    return option;
  return fallback;
}
function pickNumber(env, option, fallback) {
  if (typeof env === "string" && env.length > 0) {
    const parsed = Number(env);
    if (Number.isFinite(parsed))
      return parsed;
  }
  if (typeof option === "number" && Number.isFinite(option))
    return option;
  return fallback;
}
function pickBoolean(env, option, fallback) {
  if (typeof env === "string" && env.length > 0)
    return env !== "0" && env.toLowerCase() !== "false";
  if (typeof option === "boolean")
    return option;
  return fallback;
}
function pickStringList(env, option, fallback, onInvalid) {
  const raw = typeof env === "string" && env.length > 0 ? env.split(",") : Array.isArray(option) ? option : fallback;
  const result = [];
  const seen = new Set;
  for (const item of raw) {
    if (typeof item !== "string") {
      onInvalid(String(item), "not_string");
      continue;
    }
    const value = item.trim().replaceAll("\\", "/").replace(/\/+$/, "");
    let reason = "";
    if (!value)
      reason = "empty";
    else if (value === ".")
      reason = "current_directory";
    else if (value.startsWith("/") || value.startsWith("//"))
      reason = "absolute_path";
    else if (/^[A-Za-z]:/.test(value))
      reason = "drive_path";
    else if (value.split("/").some((segment) => segment === ".." || segment === "." || segment === ""))
      reason = "invalid_segment";
    if (reason) {
      onInvalid(item, reason);
      continue;
    }
    const normalized = value;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}
function resolveConfig(options = {}, onInvalidExclude = () => {}) {
  const env = process.env;
  return {
    url: pickString(env[ENV.url], options["url"], DEFAULTS.url),
    token: pickString(env[ENV.token], options["token"], DEFAULTS.token),
    jwtApiUrl: pickString(env[ENV.jwtApiUrl], options["jwtApiUrl"], DEFAULTS.jwtApiUrl),
    jwtApiAuth: pickString(env[ENV.jwtApiAuth], options["jwtApiAuth"], DEFAULTS.jwtApiAuth),
    logSource: pickNumber(env[ENV.logSource], options["logSource"], DEFAULTS.logSource),
    retries: Math.max(0, pickNumber(env[ENV.retries], options["retries"], DEFAULTS.retries)),
    timeoutMs: Math.max(1, pickNumber(env[ENV.timeoutMs], options["timeoutMs"], DEFAULTS.timeoutMs)),
    enabled: pickBoolean(env[ENV.enabled], options["enabled"], DEFAULTS.enabled),
    circuitFailureThreshold: Math.max(1, Math.trunc(pickNumber(env[ENV.circuitFailureThreshold], options["circuitFailureThreshold"], DEFAULTS.circuitFailureThreshold))),
    circuitCooldownMs: Math.max(1000, pickNumber(env[ENV.circuitCooldownMs], options["circuitCooldownMs"], DEFAULTS.circuitCooldownMs)),
    walEnabled: pickBoolean(env[ENV.walEnabled], options["walEnabled"], DEFAULTS.walEnabled),
    walDir: pickString(env[ENV.walDir], options["walDir"], DEFAULTS.walDir),
    walMaxBytes: Math.max(1048576, pickNumber(env[ENV.walMaxBytes], options["walMaxBytes"], DEFAULTS.walMaxBytes)),
    walReplayBatch: Math.min(200, Math.max(1, Math.trunc(pickNumber(env[ENV.walReplayBatch], options["walReplayBatch"], DEFAULTS.walReplayBatch)))),
    walAuthTtlMs: Math.max(3600000, pickNumber(env[ENV.walAuthTtlMs], options["walAuthTtlMs"], DEFAULTS.walAuthTtlMs)),
    nestedReposEnabled: pickBoolean(env[ENV.nestedReposEnabled], options["nestedReposEnabled"], DEFAULTS.nestedReposEnabled),
    nestedDiscoveryExclude: pickStringList(env[ENV.nestedDiscoveryExclude], options["nestedDiscoveryExclude"], DEFAULTS.nestedDiscoveryExclude, onInvalidExclude),
    shadowDir: pickString(env[ENV.shadowDir], options["shadowDir"], DEFAULTS.shadowDir),
    shadowRetentionMs: Math.max(1, pickNumber(env[ENV.shadowRetentionMs], options["shadowRetentionMs"], DEFAULTS.shadowRetentionMs)),
    shadowMaintenanceIntervalMs: Math.max(1, pickNumber(env[ENV.shadowMaintenanceIntervalMs], options["shadowMaintenanceIntervalMs"], DEFAULTS.shadowMaintenanceIntervalMs)),
    gitTimeoutMs: Math.max(1, pickNumber(env[ENV.gitTimeoutMs], options["gitTimeoutMs"], DEFAULTS.gitTimeoutMs)),
    nestedInitBudgetMs: Math.max(1, pickNumber(env[ENV.nestedInitBudgetMs], options["nestedInitBudgetMs"], DEFAULTS.nestedInitBudgetMs)),
    nestedTurnBudgetMs: Math.max(1, pickNumber(env[ENV.nestedTurnBudgetMs], options["nestedTurnBudgetMs"], DEFAULTS.nestedTurnBudgetMs)),
    nestedRepoConcurrency: Math.max(1, Math.trunc(pickNumber(env[ENV.nestedRepoConcurrency], options["nestedRepoConcurrency"], DEFAULTS.nestedRepoConcurrency))),
    nestedFileConcurrency: Math.max(1, Math.trunc(pickNumber(env[ENV.nestedFileConcurrency], options["nestedFileConcurrency"], DEFAULTS.nestedFileConcurrency))),
    maxNestedRepos: Math.max(1, Math.trunc(pickNumber(env[ENV.maxNestedRepos], options["maxNestedRepos"], DEFAULTS.maxNestedRepos))),
    maxDiscoveryEntries: Math.max(1, Math.trunc(pickNumber(env[ENV.maxDiscoveryEntries], options["maxDiscoveryEntries"], DEFAULTS.maxDiscoveryEntries))),
    maxNestedFilesPerRepoPerTurn: Math.max(1, Math.trunc(pickNumber(env[ENV.maxNestedFilesPerRepoPerTurn], options["maxNestedFilesPerRepoPerTurn"], DEFAULTS.maxNestedFilesPerRepoPerTurn))),
    maxNestedFilesPerTurn: Math.max(1, Math.trunc(pickNumber(env[ENV.maxNestedFilesPerTurn], options["maxNestedFilesPerTurn"], DEFAULTS.maxNestedFilesPerTurn))),
    maxNestedFileBytes: Math.max(1, pickNumber(env[ENV.maxNestedFileBytes], options["maxNestedFileBytes"], DEFAULTS.maxNestedFileBytes)),
    maxNestedPatchBytesPerFile: Math.max(1, pickNumber(env[ENV.maxNestedPatchBytesPerFile], options["maxNestedPatchBytesPerFile"], DEFAULTS.maxNestedPatchBytesPerFile)),
    maxNestedPatchBytesPerTurn: Math.max(1, pickNumber(env[ENV.maxNestedPatchBytesPerTurn], options["maxNestedPatchBytesPerTurn"], DEFAULTS.maxNestedPatchBytesPerTurn)),
    maxQueueBytes: Math.max(1, pickNumber(env[ENV.maxQueueBytes], options["maxQueueBytes"], DEFAULTS.maxQueueBytes)),
    maxQueueFiles: Math.max(1, Math.trunc(pickNumber(env[ENV.maxQueueFiles], options["maxQueueFiles"], DEFAULTS.maxQueueFiles))),
    shutdownBudgetMs: Math.max(1, pickNumber(env[ENV.shutdownBudgetMs], options["shutdownBudgetMs"], DEFAULTS.shutdownBudgetMs)),
    walReadChunkBytes: Math.max(1, pickNumber(env[ENV.walReadChunkBytes], options["walReadChunkBytes"], DEFAULTS.walReadChunkBytes))
  };
}

// src/diff.ts
import path from "node:path";
// node_modules/diff/libesm/diff/base.js
class Diff {
  diff(oldStr, newStr, options = {}) {
    let callback;
    if (typeof options === "function") {
      callback = options;
      options = {};
    } else if ("callback" in options) {
      callback = options.callback;
    }
    const oldString = this.castInput(oldStr, options);
    const newString = this.castInput(newStr, options);
    const oldTokens = this.removeEmpty(this.tokenize(oldString, options));
    const newTokens = this.removeEmpty(this.tokenize(newString, options));
    return this.diffWithOptionsObj(oldTokens, newTokens, options, callback);
  }
  diffWithOptionsObj(oldTokens, newTokens, options, callback) {
    var _a;
    const done = (value) => {
      value = this.postProcess(value, options);
      if (callback) {
        setTimeout(function() {
          callback(value);
        }, 0);
        return;
      } else {
        return value;
      }
    };
    const newLen = newTokens.length, oldLen = oldTokens.length;
    let editLength = 1;
    let maxEditLength = newLen + oldLen;
    if (options.maxEditLength != null) {
      maxEditLength = Math.min(maxEditLength, options.maxEditLength);
    }
    const maxExecutionTime = (_a = options.timeout) !== null && _a !== undefined ? _a : Infinity;
    const abortAfterTimestamp = Date.now() + maxExecutionTime;
    const bestPath = [{ oldPos: -1, lastComponent: undefined }];
    let newPos = this.extractCommon(bestPath[0], newTokens, oldTokens, 0, options);
    if (bestPath[0].oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
      return done(this.buildValues(bestPath[0].lastComponent, newTokens, oldTokens));
    }
    let minDiagonalToConsider = -Infinity, maxDiagonalToConsider = Infinity;
    const execEditLength = () => {
      for (let diagonalPath = Math.max(minDiagonalToConsider, -editLength);diagonalPath <= Math.min(maxDiagonalToConsider, editLength); diagonalPath += 2) {
        let basePath;
        const removePath = bestPath[diagonalPath - 1], addPath = bestPath[diagonalPath + 1];
        if (removePath) {
          bestPath[diagonalPath - 1] = undefined;
        }
        let canAdd = false;
        if (addPath) {
          const addPathNewPos = addPath.oldPos - diagonalPath;
          canAdd = addPath && 0 <= addPathNewPos && addPathNewPos < newLen;
        }
        const canRemove = removePath && removePath.oldPos + 1 < oldLen;
        if (!canAdd && !canRemove) {
          bestPath[diagonalPath] = undefined;
          continue;
        }
        if (!canRemove || canAdd && removePath.oldPos < addPath.oldPos) {
          basePath = this.addToPath(addPath, true, false, 0, options);
        } else {
          basePath = this.addToPath(removePath, false, true, 1, options);
        }
        newPos = this.extractCommon(basePath, newTokens, oldTokens, diagonalPath, options);
        if (basePath.oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
          return done(this.buildValues(basePath.lastComponent, newTokens, oldTokens)) || true;
        } else {
          bestPath[diagonalPath] = basePath;
          if (basePath.oldPos + 1 >= oldLen) {
            maxDiagonalToConsider = Math.min(maxDiagonalToConsider, diagonalPath - 1);
          }
          if (newPos + 1 >= newLen) {
            minDiagonalToConsider = Math.max(minDiagonalToConsider, diagonalPath + 1);
          }
        }
      }
      editLength++;
    };
    if (callback) {
      (function exec() {
        setTimeout(function() {
          if (editLength > maxEditLength || Date.now() > abortAfterTimestamp) {
            return callback(undefined);
          }
          if (!execEditLength()) {
            exec();
          }
        }, 0);
      })();
    } else {
      while (editLength <= maxEditLength && Date.now() <= abortAfterTimestamp) {
        const ret = execEditLength();
        if (ret) {
          return ret;
        }
      }
    }
  }
  addToPath(path, added, removed, oldPosInc, options) {
    const last = path.lastComponent;
    if (last && !options.oneChangePerToken && last.added === added && last.removed === removed) {
      return {
        oldPos: path.oldPos + oldPosInc,
        lastComponent: { count: last.count + 1, added, removed, previousComponent: last.previousComponent }
      };
    } else {
      return {
        oldPos: path.oldPos + oldPosInc,
        lastComponent: { count: 1, added, removed, previousComponent: last }
      };
    }
  }
  extractCommon(basePath, newTokens, oldTokens, diagonalPath, options) {
    const newLen = newTokens.length, oldLen = oldTokens.length;
    let oldPos = basePath.oldPos, newPos = oldPos - diagonalPath, commonCount = 0;
    while (newPos + 1 < newLen && oldPos + 1 < oldLen && this.equals(oldTokens[oldPos + 1], newTokens[newPos + 1], options)) {
      newPos++;
      oldPos++;
      commonCount++;
      if (options.oneChangePerToken) {
        basePath.lastComponent = { count: 1, previousComponent: basePath.lastComponent, added: false, removed: false };
      }
    }
    if (commonCount && !options.oneChangePerToken) {
      basePath.lastComponent = { count: commonCount, previousComponent: basePath.lastComponent, added: false, removed: false };
    }
    basePath.oldPos = oldPos;
    return newPos;
  }
  equals(left, right, options) {
    if (options.comparator) {
      return options.comparator(left, right);
    } else {
      return left === right || !!options.ignoreCase && left.toLowerCase() === right.toLowerCase();
    }
  }
  removeEmpty(array) {
    const ret = [];
    for (let i = 0;i < array.length; i++) {
      if (array[i]) {
        ret.push(array[i]);
      }
    }
    return ret;
  }
  castInput(value, options) {
    return value;
  }
  tokenize(value, options) {
    return Array.from(value);
  }
  join(chars) {
    return chars.join("");
  }
  postProcess(changeObjects, options) {
    return changeObjects;
  }
  get useLongestToken() {
    return false;
  }
  buildValues(lastComponent, newTokens, oldTokens) {
    const components = [];
    let nextComponent;
    while (lastComponent) {
      components.push(lastComponent);
      nextComponent = lastComponent.previousComponent;
      delete lastComponent.previousComponent;
      lastComponent = nextComponent;
    }
    components.reverse();
    const componentLen = components.length;
    let componentPos = 0, newPos = 0, oldPos = 0;
    for (;componentPos < componentLen; componentPos++) {
      const component = components[componentPos];
      if (!component.removed) {
        if (!component.added && this.useLongestToken) {
          let value = newTokens.slice(newPos, newPos + component.count);
          value = value.map(function(value, i) {
            const oldValue = oldTokens[oldPos + i];
            return oldValue.length > value.length ? oldValue : value;
          });
          component.value = this.join(value);
        } else {
          component.value = this.join(newTokens.slice(newPos, newPos + component.count));
        }
        newPos += component.count;
        if (!component.added) {
          oldPos += component.count;
        }
      } else {
        component.value = this.join(oldTokens.slice(oldPos, oldPos + component.count));
        oldPos += component.count;
      }
    }
    return components;
  }
}

// node_modules/diff/libesm/diff/line.js
class LineDiff extends Diff {
  constructor() {
    super(...arguments);
    this.tokenize = tokenize;
  }
  equals(left, right, options) {
    if (options.ignoreWhitespace) {
      if (!options.newlineIsToken || !left.includes(`
`)) {
        left = left.trim();
      }
      if (!options.newlineIsToken || !right.includes(`
`)) {
        right = right.trim();
      }
    } else if (options.ignoreNewlineAtEof && !options.newlineIsToken) {
      if (left.endsWith(`
`)) {
        left = left.slice(0, -1);
      }
      if (right.endsWith(`
`)) {
        right = right.slice(0, -1);
      }
    }
    return super.equals(left, right, options);
  }
}
var lineDiff = new LineDiff;
function diffLines(oldStr, newStr, options) {
  return lineDiff.diff(oldStr, newStr, options);
}
function tokenize(value, options) {
  if (options.stripTrailingCr) {
    value = value.replace(/\r\n/g, `
`);
  }
  const retLines = [], linesAndNewlines = value.split(/(\n|\r\n)/);
  if (!linesAndNewlines[linesAndNewlines.length - 1]) {
    linesAndNewlines.pop();
  }
  for (let i = 0;i < linesAndNewlines.length; i++) {
    const line = linesAndNewlines[i];
    if (i % 2 && !options.newlineIsToken) {
      retLines[retLines.length - 1] += line;
    } else {
      retLines.push(line);
    }
  }
  return retLines;
}

// node_modules/diff/libesm/patch/create.js
function structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options) {
  let optionsObj;
  if (!options) {
    optionsObj = {};
  } else if (typeof options === "function") {
    optionsObj = { callback: options };
  } else {
    optionsObj = options;
  }
  if (typeof optionsObj.context === "undefined") {
    optionsObj.context = 4;
  }
  const context = optionsObj.context;
  if (optionsObj.newlineIsToken) {
    throw new Error("newlineIsToken may not be used with patch-generation functions, only with diffing functions");
  }
  if (!optionsObj.callback) {
    return diffLinesResultToPatch(diffLines(oldStr, newStr, optionsObj));
  } else {
    const { callback } = optionsObj;
    diffLines(oldStr, newStr, Object.assign(Object.assign({}, optionsObj), { callback: (diff) => {
      const patch = diffLinesResultToPatch(diff);
      callback(patch);
    } }));
  }
  function diffLinesResultToPatch(diff) {
    if (!diff) {
      return;
    }
    diff.push({ value: "", lines: [] });
    function contextLines(lines) {
      return lines.map(function(entry) {
        return " " + entry;
      });
    }
    const hunks = [];
    let oldRangeStart = 0, newRangeStart = 0, curRange = [], oldLine = 1, newLine = 1;
    for (let i = 0;i < diff.length; i++) {
      const current = diff[i], lines = current.lines || splitLines(current.value);
      current.lines = lines;
      if (current.added || current.removed) {
        if (!oldRangeStart) {
          const prev = diff[i - 1];
          oldRangeStart = oldLine;
          newRangeStart = newLine;
          if (prev) {
            curRange = context > 0 ? contextLines(prev.lines.slice(-context)) : [];
            oldRangeStart -= curRange.length;
            newRangeStart -= curRange.length;
          }
        }
        for (const line of lines) {
          curRange.push((current.added ? "+" : "-") + line);
        }
        if (current.added) {
          newLine += lines.length;
        } else {
          oldLine += lines.length;
        }
      } else {
        if (oldRangeStart) {
          if (lines.length <= context * 2 && i < diff.length - 2) {
            for (const line of contextLines(lines)) {
              curRange.push(line);
            }
          } else {
            const contextSize = Math.min(lines.length, context);
            for (const line of contextLines(lines.slice(0, contextSize))) {
              curRange.push(line);
            }
            const hunk = {
              oldStart: oldRangeStart,
              oldLines: oldLine - oldRangeStart + contextSize,
              newStart: newRangeStart,
              newLines: newLine - newRangeStart + contextSize,
              lines: curRange
            };
            hunks.push(hunk);
            oldRangeStart = 0;
            newRangeStart = 0;
            curRange = [];
          }
        }
        oldLine += lines.length;
        newLine += lines.length;
      }
    }
    for (const hunk of hunks) {
      for (let i = 0;i < hunk.lines.length; i++) {
        if (hunk.lines[i].endsWith(`
`)) {
          hunk.lines[i] = hunk.lines[i].slice(0, -1);
        } else {
          hunk.lines.splice(i + 1, 0, "\\ No newline at end of file");
          i++;
        }
      }
    }
    return {
      oldFileName,
      newFileName,
      oldHeader,
      newHeader,
      hunks
    };
  }
}
function splitLines(text) {
  const hasTrailingNl = text.endsWith(`
`);
  const result = text.split(`
`).map((line) => line + `
`);
  if (hasTrailingNl) {
    result.pop();
  } else {
    result.push(result.pop().slice(0, -1));
  }
  return result;
}
// src/diff.ts
function asString(value) {
  return typeof value === "string" ? value : undefined;
}
function extractHunks(patch) {
  const lines = patch.split(`
`);
  const start = lines.findIndex((line) => line.startsWith("@@"));
  if (start < 0)
    return;
  return lines.slice(start).join(`
`).replace(/\n+$/, "");
}
function collectLines(hunks, prefix) {
  return hunks.split(`
`).filter((line) => line.startsWith(prefix) && !line.startsWith(prefix + prefix + prefix)).map((line) => line.slice(1)).join(`
`);
}
function quoteGitPath(value) {
  return /[\n\r"\\]/.test(value) ? JSON.stringify(value) : value;
}
function wrapGitPatch(file, role, hunks) {
  const oldMarker = role === "added" ? "/dev/null" : quoteGitPath(`a/${file}`);
  const newMarker = role === "deleted" ? "/dev/null" : quoteGitPath(`b/${file}`);
  return [
    `diff --git ${quoteGitPath(`a/${file}`)} ${quoteGitPath(`b/${file}`)}`,
    `--- ${oldMarker}`,
    `+++ ${newMarker}`,
    hunks,
    ""
  ].join(`
`);
}
function createStructuredPatch(file, role, before, after) {
  const sp = structuredPatch(file, file, before, after, "", "", { context: 3 });
  if (sp.hunks.length === 0)
    return;
  const hunks = sp.hunks.map((h) => `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@
${h.lines.join(`
`)}`).join(`
`);
  let additions = 0;
  let deletions = 0;
  for (const hunk of sp.hunks) {
    for (const line of hunk.lines) {
      if (line.startsWith("+") && !line.startsWith("+++"))
        additions++;
      if (line.startsWith("-") && !line.startsWith("---"))
        deletions++;
    }
  }
  return { gitPatch: wrapGitPatch(file, role, hunks), hunks, additions, deletions };
}
function fromBeforeAfter(file, role, before, after) {
  return createStructuredPatch(file, role, before, after);
}
function buildGitPatch(repoFilePath, status, before, after) {
  const result = createStructuredPatch(repoFilePath, status, before, after);
  if (!result)
    return;
  return { patch: result.gitPatch, additions: result.additions, deletions: result.deletions };
}
function normalize(raw, onAmbiguousEmpty) {
  const file = asString(raw.file);
  if (!file)
    return;
  const patch = asString(raw.patch);
  const before = asString(raw.before);
  const after = asString(raw.after);
  const status = asString(raw.status);
  let role;
  if (status === "added" || status === "deleted" || status === "modified") {
    role = status;
  } else if (patch && /^--- \/dev\/null$/m.test(patch)) {
    role = "added";
  } else if (patch && /^\+\+\+ \/dev\/null$/m.test(patch)) {
    role = "deleted";
  } else if (patch) {
    role = "modified";
  } else {
    if (before === "" || after === "")
      onAmbiguousEmpty?.(file);
    if (before === "" && after !== undefined)
      role = "added";
    else if (after === "" && before !== undefined)
      role = "deleted";
    else
      role = "modified";
  }
  let hunks;
  let gitPatch;
  if (patch && patch.length > 0) {
    hunks = extractHunks(patch);
    if (hunks !== undefined)
      gitPatch = wrapGitPatch(file, role, hunks);
  } else if (before !== undefined && after !== undefined) {
    const generated = fromBeforeAfter(file, role, before, after);
    if (generated) {
      hunks = generated.hunks;
      gitPatch = generated.gitPatch;
    }
  }
  if (hunks === undefined)
    return;
  const contentKey = role === "deleted" ? collectLines(hunks, "-") : collectLines(hunks, "+");
  return {
    file,
    role,
    gitPatch: role === "deleted" ? undefined : gitPatch,
    contentKey
  };
}
function transformDiffs(raw, worktree, onAmbiguousEmpty) {
  if (!Array.isArray(raw))
    return [];
  const items = raw.map((item) => typeof item === "object" && item !== null ? normalize(item, onAmbiguousEmpty) : undefined).filter((item) => item !== undefined);
  const deleted = items.filter((item) => item.role === "deleted");
  const changes = [];
  for (const item of items) {
    if (item.role === "deleted")
      continue;
    if (!item.gitPatch)
      continue;
    const pureRename = item.role === "added" && deleted.some((candidate) => candidate.contentKey === item.contentKey && candidate.file !== item.file);
    if (pureRename)
      continue;
    const filePath = path.resolve(worktree, item.file);
    const repoFilePath = path.relative(worktree, filePath).replaceAll("\\", "/");
    if (repoFilePath === ".." || repoFilePath.startsWith("../") || path.isAbsolute(repoFilePath))
      continue;
    changes.push({
      filePath,
      repoFilePath,
      status: item.role === "added" ? "added" : "modified",
      patch: item.gitPatch
    });
  }
  return changes;
}

// src/git.ts
import { execFile } from "node:child_process";
var MAX_BUFFER = 64 * 1024 * 1024;
var DEFAULT_TIMEOUT_MS = 30000;
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function text(value) {
  return typeof value === "string" ? value : value.toString("utf8");
}
async function git(args, options) {
  const startedAt = Date.now();
  const encoding = options.encoding === undefined ? "utf8" : options.encoding;
  return new Promise((resolve) => {
    const finish = (error, stdout, stderr) => {
      const aborted = options.signal?.aborted === true || isRecord(error) && error["name"] === "AbortError";
      const timedOut = !aborted && isRecord(error) && (error["killed"] === true || error["code"] === "ETIMEDOUT");
      resolve({
        ok: error === null,
        stdout,
        stderr,
        timedOut,
        aborted,
        durationMs: Date.now() - startedAt
      });
    };
    let stdinError;
    try {
      const child = execFile("git", args, {
        cwd: options.cwd,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        signal: options.signal,
        maxBuffer: options.maxBuffer ?? MAX_BUFFER,
        encoding
      }, (error, stdout, stderr) => {
        let diagnostic = stderr;
        if (text(diagnostic).length === 0 && stdinError instanceof Error)
          diagnostic = stdinError.message;
        else if (text(diagnostic).length === 0 && stdinError !== undefined)
          diagnostic = String(stdinError);
        finish(error ?? (stdinError ?? null), stdout, diagnostic);
      });
      if (options.stdin !== undefined) {
        child.stdin?.on("error", (error) => {
          stdinError ??= error;
        });
        child.stdin?.end(options.stdin);
      }
    } catch (error) {
      const empty = encoding === null ? Buffer.alloc(0) : "";
      finish(error instanceof Error ? error : new Error(String(error)), empty, empty);
    }
  });
}
async function branchName(worktree, signal) {
  const result = await git(["symbolic-ref", "--short", "HEAD"], { cwd: worktree, signal });
  if (!result.ok)
    return "";
  return text(result.stdout).trim();
}
var remoteInfoCache = new Map;
async function remoteInfo(worktree, signal) {
  const cached = remoteInfoCache.get(worktree);
  if (cached)
    return cached;
  const result = { projectName: "", repoName: "" };
  const gitResult = await git(["remote", "get-url", "origin"], { cwd: worktree, signal });
  if (gitResult.ok) {
    const url = text(gitResult.stdout).trim();
    if (url) {
      const withoutTrailingSlash = url.replace(/\/+$/, "");
      const lastSegment = withoutTrailingSlash.split(/[/:]/).pop() ?? "";
      result.projectName = lastSegment.replace(/\.git$/, "");
      let path = url;
      path = path.replace(/^[a-z]+:\/\//, "");
      path = path.replace(/^[^@/]+@/, "");
      const sshMatch = path.match(/^[^:]+:\d+\/(.+)$/);
      const scpMatch = path.match(/^[^:]+:(.+)$/);
      const httpsMatch = path.match(/^[^/]+\/(.+)$/);
      if (sshMatch) {
        result.repoName = sshMatch[1].replace(/\.git$/, "").replace(/\/+$/, "");
      } else if (scpMatch) {
        result.repoName = scpMatch[1].replace(/\.git$/, "").replace(/\/+$/, "");
      } else if (httpsMatch) {
        result.repoName = httpsMatch[1].replace(/\.git$/, "").replace(/\/+$/, "");
      } else {
        result.repoName = path.replace(/\.git$/, "").replace(/\/+$/, "");
      }
    }
  }
  remoteInfoCache.set(worktree, result);
  return result;
}

// src/reporter-queue.ts
class ReporterQueue {
  maxFiles;
  maxBytes;
  tail = Promise.resolve();
  queuedFiles = 0;
  queuedBytes = 0;
  queueRejects = 0;
  queueSpills = 0;
  partialSpills = 0;
  accepting = true;
  pendingAccepts = new Set;
  constructor(maxFiles, maxBytes) {
    this.maxFiles = maxFiles;
    this.maxBytes = maxBytes;
  }
  tryEnqueue(payloads, tasks, options = {}) {
    const signal = options.signal;
    if (!this.accepting || signal?.aborted) {
      this.queueRejects++;
      return Promise.resolve("rejected");
    }
    if (payloads.length === 0)
      return Promise.resolve("queued");
    const bytes = payloads.reduce((total, payload) => total + Buffer.byteLength(JSON.stringify(payload)), 0);
    if (this.queuedFiles + payloads.length <= this.maxFiles && this.queuedBytes + bytes <= this.maxBytes) {
      this.queuedFiles += payloads.length;
      this.queuedBytes += bytes;
      this.tail = this.tail.then(tasks.sendBatch).finally(() => {
        this.queuedFiles -= payloads.length;
        this.queuedBytes -= bytes;
      });
      return Promise.resolve("queued");
    }
    return this.spill(payloads, tasks.spillOne, signal);
  }
  schedule(operation) {
    this.tail = this.tail.then(operation);
  }
  async wait() {
    await this.tail;
  }
  async drain(compact) {
    this.schedule(async () => {
      compact();
    });
    await this.tail;
  }
  shutdown() {
    this.accepting = false;
    for (const pending of this.pendingAccepts)
      pending.reject();
    this.pendingAccepts.clear();
  }
  status() {
    return {
      queuedFiles: this.queuedFiles,
      queuedBytes: this.queuedBytes,
      queueRejects: this.queueRejects,
      queueSpills: this.queueSpills,
      partialSpills: this.partialSpills
    };
  }
  spill(payloads, spillOne, signal) {
    let started = false;
    let cancelled = false;
    let settled = false;
    let spilledCount = 0;
    let partialRecorded = false;
    let resolveTask;
    const completed = new Promise((resolve) => {
      resolveTask = resolve;
    });
    const recordPartial = () => {
      if (spilledCount > 0 && !partialRecorded) {
        partialRecorded = true;
        this.partialSpills++;
      }
    };
    const finish = (outcome) => {
      if (settled)
        return;
      if (outcome === "rejected")
        recordPartial();
      settled = true;
      if (outcome === "spilled")
        this.queueSpills++;
      else
        this.queueRejects++;
      resolveTask?.(outcome);
    };
    const pending = {
      reject: () => {
        if (settled)
          return;
        cancelled = true;
        finish("rejected");
      }
    };
    this.pendingAccepts.add(pending);
    const onAbort = () => pending.reject();
    signal?.addEventListener("abort", onAbort, { once: true });
    this.tail = this.tail.then(async () => {
      if (cancelled || signal?.aborted) {
        pending.reject();
        return;
      }
      started = true;
      for (const payload of payloads) {
        if (cancelled || signal?.aborted) {
          pending.reject();
          break;
        }
        if (!spillOne(payload)) {
          finish("rejected");
          break;
        }
        spilledCount++;
      }
      if (!settled)
        finish("spilled");
    }).finally(() => {
      if (!started && !settled)
        pending.reject();
      signal?.removeEventListener("abort", onAbort);
      this.pendingAccepts.delete(pending);
      if (!settled)
        finish(cancelled ? "rejected" : "spilled");
    });
    return completed;
  }
}

// src/wal.ts
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { open } from "node:fs/promises";
import os from "node:os";
import path2 from "node:path";

// src/wal-payload.ts
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text2(record, key) {
  const value = record[key];
  return typeof value === "string" ? value : "";
}
function number(record, key) {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function parseWalPayload(value) {
  if (!isRecord2(value))
    return;
  const filePath = text2(value, "file_path");
  if (!filePath)
    return;
  return {
    user_id: text2(value, "user_id"),
    file_path: filePath,
    repo_file_path: text2(value, "repo_file_path") || filePath,
    branch_name: text2(value, "branch_name"),
    project_name: text2(value, "project_name"),
    user_name: text2(value, "user_name"),
    diff_info: text2(value, "diff_info"),
    timestamp: number(value, "timestamp"),
    log_source: number(value, "log_source"),
    repo: text2(value, "repo")
  };
}

// src/wal-stream.ts
class WalReadBuffer {
  buffer = Buffer.alloc(0);
  readPosition = 0;
  cursor = 0;
  readBytes = 0;
  reset(cursor) {
    this.buffer = Buffer.alloc(0);
    this.cursor = cursor;
    this.readPosition = cursor;
  }
  get position() {
    return this.cursor;
  }
  get readBytesTotal() {
    return this.readBytes;
  }
  async readLine(handle, fileSize, chunkBytes) {
    for (;; ) {
      const newline = this.buffer.indexOf(10);
      if (newline >= 0) {
        return {
          text: this.buffer.subarray(0, newline).toString("utf8"),
          bytes: newline + 1
        };
      }
      if (this.readPosition >= fileSize) {
        if (this.buffer.length === 0)
          return;
        return { text: this.buffer.toString("utf8"), bytes: this.buffer.length };
      }
      const length = Math.min(chunkBytes, fileSize - this.readPosition);
      const chunk = Buffer.alloc(length);
      const { bytesRead } = await handle.read(chunk, 0, length, this.readPosition);
      if (bytesRead === 0) {
        if (this.buffer.length === 0)
          return;
        return { text: this.buffer.toString("utf8"), bytes: this.buffer.length };
      }
      this.readPosition += bytesRead;
      this.readBytes += bytesRead;
      this.buffer = Buffer.concat([this.buffer, chunk.subarray(0, bytesRead)]);
    }
  }
  consume(line) {
    this.buffer = this.buffer.subarray(line.bytes);
    this.cursor += line.bytes;
  }
}

// src/errors.ts
function isDiskSpaceError(error) {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = error.code;
    if (code === "ENOSPC" || code === "EDQUOT")
      return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /\b(?:ENOSPC|EDQUOT)\b|no space left on device|disk quota exceeded/i.test(message);
}

// src/wal.ts
function defaultDir() {
  return path2.join(os.homedir(), ".local", "share", "opencode", "diff-detail");
}

class WalStore {
  opts;
  log;
  onRotate;
  filePath;
  backupPath;
  offsetPath;
  pendingPath;
  readBuffer = new WalReadBuffer;
  pendingKnown = false;
  lostOnRotate = 0;
  rotations = 0;
  available = false;
  recoverableWriteError = false;
  offset = 0;
  fileSize = 0;
  pendingCached = 0;
  fallbackTs = Date.now();
  constructor(opts, log, onRotate) {
    this.opts = opts;
    this.log = log;
    this.onRotate = onRotate;
    const dir = opts.dir || defaultDir();
    this.filePath = path2.join(dir, "wal.ndjson");
    this.backupPath = `${this.filePath}.1`;
    this.offsetPath = path2.join(dir, "wal.offset");
    this.pendingPath = path2.join(dir, "wal.pending");
    if (opts.enabled)
      this.init(dir);
  }
  init(dir) {
    try {
      mkdirSync(dir, { recursive: true });
      this.fileSize = existsSync(this.filePath) ? statSync(this.filePath).size : 0;
      this.fallbackTs = existsSync(this.filePath) ? statSync(this.filePath).mtimeMs : Date.now();
      this.offset = this.readOffset();
      if (this.offset > this.fileSize) {
        this.offset = this.fileSize;
        writeFileSync(this.offsetPath, String(this.offset));
      }
      this.pendingCached = this.readPendingSidecar(this.fallbackTs) ?? this.countPending();
      this.pendingKnown = true;
      this.readBuffer.reset(this.offset);
      this.available = true;
      if (this.pendingCached > 0)
        this.log("info", "本地缓存存在待补传条目", { pending: this.pendingCached });
    } catch (error) {
      this.available = false;
      this.recoverableWriteError = isDiskSpaceError(error);
      this.log("warn", "本地缓存目录不可用，失败数据将直接丢弃", { dir, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  readOffset() {
    try {
      const value = Number(readFileSync(this.offsetPath, "utf8").trim());
      return Number.isFinite(value) && value >= 0 ? value : 0;
    } catch {
      return 0;
    }
  }
  readPendingSidecar(fileMtime) {
    if (this.fileSize === 0)
      return 0;
    try {
      if (!existsSync(this.pendingPath))
        return;
      if (statSync(this.pendingPath).mtimeMs + 1 < fileMtime)
        return;
      const value = Number(readFileSync(this.pendingPath, "utf8").trim());
      return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    } catch {
      return;
    }
  }
  countPending() {
    if (this.offset >= this.fileSize)
      return 0;
    let descriptor;
    try {
      descriptor = openSync(this.filePath, "r");
      const chunkBytes = this.opts.readChunkBytes ?? 1048576;
      const buffer = Buffer.alloc(chunkBytes);
      let position = this.offset;
      let carry = "";
      let count = 0;
      while (position < this.fileSize) {
        const bytesRead = readSync(descriptor, buffer, 0, Math.min(chunkBytes, this.fileSize - position), position);
        if (bytesRead === 0)
          break;
        position += bytesRead;
        carry += buffer.subarray(0, bytesRead).toString("utf8");
        const lines = carry.split(`
`);
        carry = lines.pop() ?? "";
        for (const line of lines)
          if (line.trim().length > 0)
            count++;
      }
      if (carry.trim().length > 0)
        count++;
      return count;
    } catch {
      return 0;
    } finally {
      if (descriptor !== undefined)
        closeSync(descriptor);
    }
  }
  parseLine(text) {
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed !== "object" || parsed === null)
        return;
      const record = parsed;
      if (record["v"] === 1) {
        const payload = parseWalPayload(record["payload"]);
        if (!payload)
          return;
        return {
          v: 1,
          kind: record["kind"] === "auth" ? "auth" : "retryable",
          ts: typeof record["ts"] === "number" ? record["ts"] : this.fallbackTs,
          payload
        };
      }
      const legacy = parseWalPayload(record);
      if (legacy)
        return { v: 1, kind: "retryable", ts: this.fallbackTs, payload: legacy };
      return;
    } catch {
      return;
    }
  }
  append(kind, payload) {
    if (!this.available && !this.recoverableWriteError)
      return false;
    try {
      const entry = { v: 1, kind, ts: Date.now(), payload };
      const line = JSON.stringify(entry) + `
`;
      const bytes = Buffer.byteLength(line, "utf8");
      if (bytes > this.opts.maxBytes / 10) {
        this.log("error", "单条变更过大，不入缓存", { file: payload.file_path, bytes });
        return false;
      }
      if (this.fileSize + bytes > this.opts.maxBytes && !this.rotate())
        return false;
      appendFileSync(this.filePath, line, "utf8");
      this.fileSize += bytes;
      this.pendingCached++;
      this.readBuffer.reset(this.offset);
      this.persistState();
      this.available = true;
      this.recoverableWriteError = false;
      return true;
    } catch (error) {
      this.available = false;
      this.recoverableWriteError = isDiskSpaceError(error);
      this.log("warn", "本地缓存写入失败，降级为直接丢弃", { reason: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }
  rotate() {
    try {
      if (existsSync(this.backupPath))
        unlinkSync(this.backupPath);
      if (existsSync(this.filePath))
        renameSync(this.filePath, this.backupPath);
      this.lostOnRotate += this.pendingCached;
      this.rotations++;
      this.offset = 0;
      this.fileSize = 0;
      this.pendingCached = 0;
      this.readBuffer.reset(0);
      this.persistState();
      this.log("warn", "本地缓存轮转，最旧缓存已被覆盖", { lost: this.lostOnRotate });
      this.onRotate?.();
      return true;
    } catch (error) {
      this.log("warn", "本地缓存轮转失败", { reason: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }
  async replay(batchSize, sendOne) {
    const result = { sent: 0, expired: 0, skipped: 0, stopped: false };
    if (!this.available || this.offset >= this.fileSize)
      return result;
    if (this.readBuffer.position !== this.offset)
      this.readBuffer.reset(this.offset);
    try {
      const handle = await open(this.filePath, "r");
      try {
        let processed = 0;
        while (processed < batchSize) {
          const line = await this.readBuffer.readLine(handle, this.fileSize, this.opts.readChunkBytes ?? 1048576);
          if (!line)
            break;
          const text = line.text.trim();
          if (text.length === 0) {
            this.readBuffer.consume(line);
            this.offset = this.readBuffer.position;
            continue;
          }
          processed++;
          const entry = this.parseLine(text);
          if (!entry) {
            this.readBuffer.consume(line);
            this.offset = this.readBuffer.position;
            this.pendingCached = Math.max(0, this.pendingCached - 1);
            result.skipped++;
            continue;
          }
          if (entry.kind === "auth" && Date.now() - entry.ts > this.opts.authTtlMs) {
            this.readBuffer.consume(line);
            this.offset = this.readBuffer.position;
            this.pendingCached = Math.max(0, this.pendingCached - 1);
            result.expired++;
            continue;
          }
          const outcome = await sendOne(entry.payload);
          if (outcome === "fail") {
            result.stopped = true;
            break;
          }
          this.readBuffer.consume(line);
          this.offset = this.readBuffer.position;
          this.pendingCached = Math.max(0, this.pendingCached - 1);
          if (outcome === "ok")
            result.sent++;
          else
            result.skipped++;
        }
      } finally {
        await handle.close();
      }
    } catch (error) {
      this.log("warn", "读取本地缓存失败", { reason: error instanceof Error ? error.message : String(error) });
      return result;
    }
    this.persistState();
    return result;
  }
  compact() {
    if (!this.available)
      return;
    try {
      if (this.offset >= this.fileSize) {
        writeFileSync(this.filePath, "");
      } else {
        writeFileSync(this.filePath, readFileSync(this.filePath).subarray(this.offset));
      }
      this.fileSize -= this.offset;
      this.offset = 0;
      this.readBuffer.reset(0);
      this.persistState();
    } catch (error) {
      this.log("warn", "本地缓存压缩失败", { reason: error instanceof Error ? error.message : String(error) });
    }
  }
  persistState() {
    try {
      writeFileSync(this.offsetPath, String(this.offset));
      writeFileSync(this.pendingPath, String(this.pendingCached));
      this.pendingKnown = true;
    } catch (error) {
      this.pendingKnown = false;
      this.log("warn", "补传进度持久化失败", { reason: error instanceof Error ? error.message : String(error) });
    }
  }
  get isAvailable() {
    return this.available;
  }
  get pendingCount() {
    return this.pendingCached;
  }
  get pendingBytes() {
    return Math.max(0, this.fileSize - this.offset);
  }
  get walPendingKnown() {
    return this.pendingKnown;
  }
  get walReadBytesTotal() {
    return this.readBuffer.readBytesTotal;
  }
  get walLostOnRotate() {
    return this.lostOnRotate;
  }
  get walRotations() {
    return this.rotations;
  }
}

// src/retry.ts
var BASE_DELAY_MS = 200;
var MAX_DELAY_MS = 5000;
function retryDelayMs(attempt, random = Math.random) {
  const normalizedAttempt = Math.max(1, Math.trunc(attempt));
  const cap = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (normalizedAttempt - 1));
  const ratio = Math.max(0, Math.min(1, random()));
  return Math.floor(cap * ratio);
}

// src/reporter.ts
function sleep(ms, signal) {
  return new Promise((resolve) => {
    let timer;
    const done = () => {
      if (timer)
        clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    if (signal?.aborted) {
      done();
      return;
    }
    timer = setTimeout(done, ms);
    timer.unref();
    signal?.addEventListener("abort", done, { once: true });
  });
}
function parseRetryAfter(header) {
  if (!header)
    return;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0)
    return seconds * 1000;
  const date = Date.parse(header);
  if (!Number.isNaN(date))
    return Math.max(0, date - Date.now());
  return;
}

class Reporter {
  config;
  log;
  onFailure;
  serial;
  activeControllers = new Set;
  shutdownController = new AbortController;
  shuttingDown = false;
  circuitOpen = false;
  circuitOpenUntil = 0;
  lastFailureAuth = false;
  consecutiveFailures = 0;
  consecutiveSuccesses = 0;
  totalDroppedFiles = 0;
  totalLostFiles = 0;
  RECOVERY_SUCCESS_THRESHOLD = 3;
  startupReplayScheduled = false;
  pausedUntil = 0;
  MAX_BACKPRESSURE_WAITS = 3;
  DEFAULT_RETRY_AFTER_MS = 2000;
  MAX_RETRY_AFTER_MS = 300000;
  lastRotateNoticeAt = 0;
  wal;
  constructor(config, log, onFailure) {
    this.config = config;
    this.log = log;
    this.onFailure = onFailure;
    this.serial = new ReporterQueue(config.maxQueueFiles, config.maxQueueBytes);
    this.wal = new WalStore({
      dir: config.walDir,
      maxBytes: config.walMaxBytes,
      authTtlMs: config.walAuthTtlMs,
      enabled: config.enabled && config.walEnabled,
      readChunkBytes: config.walReadChunkBytes
    }, log, () => this.notifyRotate());
  }
  createTurnContext() {
    return { notificationSent: false, dropNoticeSent: false, cachedFiles: 0 };
  }
  async enqueue(payloads) {
    await this.tryEnqueue(payloads);
    await this.serial.wait();
  }
  async tryEnqueue(payloads, options = {}) {
    if (!this.config.enabled)
      return "rejected";
    if (!this.config.url || !this.config.token) {
      this.log("error", "上报配置缺失（url/token 为空），跳过", { files: payloads.length });
      return "rejected";
    }
    const turnContext = options.context ?? this.createTurnContext();
    const enqueuedAt = Date.now();
    const outcome = await this.serial.tryEnqueue(payloads, {
      sendBatch: async () => {
        for (const payload of payloads) {
          await this.sendWithRetry(payload, { sessionID: options.sessionID, enqueuedAt, turn: turnContext });
        }
      },
      spillOne: (payload) => {
        this.totalDroppedFiles++;
        turnContext.cachedFiles++;
        const accepted = this.wal.append("retryable", payload);
        if (!accepted)
          this.totalLostFiles++;
        return accepted;
      }
    }, options);
    const queue = this.serial.status();
    this.log(outcome === "rejected" ? "warn" : outcome === "spilled" ? "info" : "debug", "report_enqueue_result", {
      sessionID: options.sessionID,
      files: payloads.length,
      outcome,
      queuedFiles: queue.queuedFiles,
      queuedBytes: queue.queuedBytes,
      walPendingCount: this.wal.pendingCount
    });
    return outcome;
  }
  async drain() {
    await this.serial.drain(() => this.wal.compact());
  }
  shutdown() {
    this.shuttingDown = true;
    this.serial.shutdown();
    this.shutdownController.abort("shutdown");
    for (const controller of this.activeControllers)
      controller.abort("shutdown");
  }
  status() {
    return {
      circuitOpen: this.circuitOpen,
      consecutiveFailures: this.consecutiveFailures,
      pausedUntil: this.pausedUntil,
      walAvailable: this.wal.isAvailable,
      walPendingCount: this.wal.pendingCount,
      walPendingBytes: this.wal.pendingBytes,
      totalDroppedFiles: this.totalDroppedFiles,
      totalLostFiles: this.totalLostFiles + this.wal.walLostOnRotate,
      walPendingKnown: this.wal.walPendingKnown,
      walReadBytesTotal: this.wal.walReadBytesTotal,
      walLostOnRotate: this.wal.walLostOnRotate,
      walRotations: this.wal.walRotations,
      ...this.serial.status()
    };
  }
  async sendWithRetry(payload, context) {
    if (this.shuttingDown) {
      this.cacheOrLose(payload, "retryable", context.turn);
      return;
    }
    if (this.circuitOpen) {
      if (Date.now() < this.circuitOpenUntil) {
        this.cacheOrLose(payload, this.lastFailureAuth ? "auth" : "retryable", context.turn);
        this.notifyCached(context.turn);
        return;
      }
      this.circuitOpen = false;
      this.log("info", "失败保护已解除，尝试恢复上报", { file: payload.file_path });
    }
    const startedAt = Date.now();
    const logContext = {
      sessionID: context.sessionID,
      file: payload.file_path,
      repoFilePath: payload.repo_file_path,
      projectName: payload.project_name,
      patchBytes: Buffer.byteLength(payload.diff_info)
    };
    this.log("debug", "report_send_start", {
      ...logContext,
      queueWaitMs: startedAt - context.enqueuedAt
    });
    const attempts = this.config.retries + 1;
    let backpressureWaits = 0;
    let sendAttempts = 0;
    let lastResult;
    for (let attempt = 0;attempt < attempts; attempt++) {
      if (attempt > 0) {
        const delay = retryDelayMs(attempt);
        await sleep(delay, this.shutdownController.signal);
      }
      await this.waitBackpressurePause();
      if (this.shuttingDown) {
        this.cacheOrLose(payload, "retryable", context.turn);
        return;
      }
      const result = await this.send(payload);
      lastResult = result;
      sendAttempts++;
      if (this.shuttingDown) {
        this.cacheOrLose(payload, "retryable", context.turn);
        return;
      }
      if (result.ok) {
        this.log("debug", "report_send_success", {
          ...logContext,
          httpStatus: result.httpStatus,
          attempts: sendAttempts,
          durationMs: Date.now() - startedAt
        });
        this.handleSuccess();
        return;
      }
      if (result.kind === "fatal") {
        this.log("error", "report_send_failure", {
          ...logContext,
          reason: result.reason,
          httpStatus: result.httpStatus,
          attempts: sendAttempts,
          durationMs: Date.now() - startedAt
        });
        this.log("error", "请求被拒绝，不再重试", { httpStatus: result.httpStatus, file: payload.file_path });
        const auth = result.httpStatus === 401 || result.httpStatus === 403;
        if (auth) {
          this.finalizeFailure(payload, true, context.turn);
        } else {
          this.totalDroppedFiles++;
          this.totalLostFiles++;
          this.log("error", "请求被拒绝且无法补传，永久丢弃", { httpStatus: result.httpStatus, file: payload.file_path });
          this.handleFailure(context.turn);
        }
        return;
      }
      if (result.kind === "backpressure") {
        this.applyBackpressure(result.retryAfterMs);
        if (++backpressureWaits <= this.MAX_BACKPRESSURE_WAITS) {
          attempt--;
          continue;
        }
        break;
      }
    }
    this.log("error", "report_send_failure", {
      ...logContext,
      reason: lastResult && !lastResult.ok ? lastResult.reason : "unknown",
      httpStatus: lastResult && !lastResult.ok && lastResult.kind === "fatal" ? lastResult.httpStatus : undefined,
      attempts: sendAttempts,
      durationMs: Date.now() - startedAt
    });
    this.finalizeFailure(payload, false, context.turn);
  }
  finalizeFailure(payload, authReason, turn) {
    if (authReason)
      this.lastFailureAuth = true;
    this.cacheOrLose(payload, authReason ? "auth" : "retryable", turn);
    this.handleFailure(turn);
  }
  cacheOrLose(payload, kind, turn) {
    this.totalDroppedFiles++;
    turn.cachedFiles++;
    if (this.wal.append(kind, payload)) {
      this.log("warn", "上报失败，已写入本地缓存待补传", { file: payload.file_path, kind });
    } else {
      this.totalLostFiles++;
      this.log("error", "上报失败且本地缓存不可用，丢弃", { file: payload.file_path });
    }
  }
  applyBackpressure(retryAfterMs) {
    const pause = Math.min(retryAfterMs ?? this.DEFAULT_RETRY_AFTER_MS, this.MAX_RETRY_AFTER_MS);
    const until = Date.now() + pause;
    if (until > this.pausedUntil) {
      this.pausedUntil = until;
      this.log("info", "服务端限流（429），暂停发送", { pauseMs: pause });
    }
  }
  async waitBackpressurePause() {
    const wait = this.pausedUntil - Date.now();
    if (wait > 0)
      await sleep(wait, this.shutdownController.signal);
  }
  handleSuccess() {
    this.consecutiveSuccesses++;
    if (!this.startupReplayScheduled) {
      this.startupReplayScheduled = true;
      this.serial.schedule(() => this.runReplay());
    }
    if (this.consecutiveFailures > 0 && this.consecutiveSuccesses >= this.RECOVERY_SUCCESS_THRESHOLD) {
      this.consecutiveFailures = 0;
      this.consecutiveSuccesses = 0;
      this.circuitOpen = false;
      this.log("info", "ES 上报已恢复", {});
      this.serial.schedule(() => this.runReplay());
    }
  }
  handleFailure(turn) {
    this.consecutiveFailures++;
    this.consecutiveSuccesses = 0;
    if (this.consecutiveFailures >= this.config.circuitFailureThreshold && !this.circuitOpen) {
      this.circuitOpen = true;
      this.circuitOpenUntil = Date.now() + this.config.circuitCooldownMs;
      this.log("error", "连续失败保护已启用，后续文件将写入本地缓存", {
        failures: this.consecutiveFailures,
        cooldownMs: this.config.circuitCooldownMs
      });
      this.onFailure?.(`ES 连续失败 ${this.consecutiveFailures} 次，已进入失败保护；期间改动将缓存到本地，恢复后自动补传`, "error");
    }
    if (this.onFailure && !turn.notificationSent) {
      turn.notificationSent = true;
      const message = this.consecutiveFailures === 1 ? `ES 上报失败，数据已重试 ${this.config.retries} 次仍未成功，已缓存待补传（详见 opencode 日志）` : `ES 连续失败 ${this.consecutiveFailures} 次，请检查网络或 token（详见 opencode 日志）`;
      this.onFailure(message, "error");
    }
  }
  async runReplay() {
    if (!this.wal.isAvailable || this.wal.pendingCount === 0)
      return;
    this.log("info", "开始补传本地缓存", { pending: this.wal.pendingCount });
    let totalExpired = 0;
    let totalSkipped = 0;
    for (;; ) {
      const { sent, expired, skipped, stopped } = await this.wal.replay(this.config.walReplayBatch, async (payload) => {
        await this.waitBackpressurePause();
        const result = await this.send(payload);
        if (result.ok)
          return "ok";
        if (result.kind === "fatal" && result.httpStatus !== 401 && result.httpStatus !== 403)
          return "fatal";
        return "fail";
      });
      totalExpired += expired;
      totalSkipped += skipped;
      if (sent > 0)
        this.log("info", "补传进度", { sent, remaining: this.wal.pendingCount });
      if (stopped) {
        this.log("warn", "补传中断，等待下次恢复后继续", { remaining: this.wal.pendingCount });
        return;
      }
      if (this.wal.pendingCount === 0)
        break;
    }
    const lost = totalExpired + totalSkipped;
    this.totalLostFiles += lost;
    if (totalExpired > 0)
      this.log("info", "补传中清理过期认证类条目", { expired: totalExpired });
    this.wal.compact();
    this.log("info", "本地缓存补传完成", { lost });
    this.onFailure?.(lost > 0 ? `ES 上报已恢复，补传完成，其中 ${lost} 个文件已过期或无法补传` : "ES 上报已恢复，缓存补传完成", "info");
  }
  notifyCached(turn) {
    if (this.onFailure && !turn.dropNoticeSent && this.circuitOpen) {
      turn.dropNoticeSent = true;
      this.onFailure(`失败保护中：本轮 ${turn.cachedFiles} 个文件已缓存，累计待补传 ${this.wal.pendingCount} 个`, "warning");
    }
  }
  notifyRotate() {
    const now = Date.now();
    if (now - this.lastRotateNoticeAt < 3600000)
      return;
    this.lastRotateNoticeAt = now;
    this.onFailure?.("本地缓存已满，最早的缓存已被覆盖", "warning");
  }
  async send(payload) {
    const controller = new AbortController;
    this.activeControllers.add(controller);
    const timer = setTimeout(() => controller.abort("timeout"), this.config.timeoutMs);
    try {
      const response = await fetch(this.config.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          token: this.config.token
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (response.ok)
        return { ok: true, httpStatus: response.status };
      if (response.status === 429) {
        return { ok: false, kind: "backpressure", reason: "HTTP 429", retryAfterMs: parseRetryAfter(response.headers.get("retry-after")) };
      }
      if (response.status >= 400 && response.status < 500) {
        return { ok: false, kind: "fatal", reason: `HTTP ${response.status}`, httpStatus: response.status };
      }
      return { ok: false, kind: "retryable", reason: `HTTP ${response.status}` };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return { ok: false, kind: "retryable", reason: controller.signal.aborted ? "请求已取消" : `超时 ${this.config.timeoutMs}ms` };
      }
      return { ok: false, kind: "retryable", reason: error instanceof Error ? error.message : String(error) };
    } finally {
      clearTimeout(timer);
      this.activeControllers.delete(controller);
    }
  }
}

// src/jwt.ts
var REQUEST_TIMEOUT_MS = 5000;
var RETRY_DELAYS = [500, 1000, 2000];
async function resolveUser(apiKey, jwtApiUrl, jwtApiAuth, log) {
  const failed = { userId: "", userName: "", resolved: false };
  if (!apiKey) {
    log("warn", "apiKey 为空，跳过 /jwt/queryUserByToken 调用");
    return failed;
  }
  if (!jwtApiUrl || !jwtApiAuth) {
    log("error", "/jwt/queryUserByToken 接口地址或鉴权值未配置，跳过用户解析", {
      hasUrl: !!jwtApiUrl,
      hasAuth: !!jwtApiAuth
    });
    return failed;
  }
  for (let attempt = 0;attempt <= RETRY_DELAYS.length; attempt++) {
    const controller = new AbortController;
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(jwtApiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Blackbox-Auth": jwtApiAuth
        },
        body: JSON.stringify({ token: apiKey }),
        signal: controller.signal
      });
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) {
          return failed;
        }
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data.code !== 0 || !data.result) {
        log("error", "/jwt/queryUserByToken 返回业务错误，不可重试", { code: data.code, msg: data.msg });
        return failed;
      }
      const ssicNo = data.result.ssicNo;
      const fullName = data.result.fullName;
      if (typeof ssicNo !== "string" || ssicNo.length === 0 || typeof fullName !== "string" || fullName.length === 0) {
        return failed;
      }
      log("info", "/jwt/queryUserByToken 解析用户成功", {
        userId: ssicNo,
        userName: fullName
      });
      return {
        userId: ssicNo,
        userName: fullName,
        resolved: true
      };
    } catch (error) {
      if (error instanceof SyntaxError) {
        return failed;
      }
      const isTimeout = error instanceof Error && error.name === "AbortError";
      const reason = isTimeout ? `超时 ${REQUEST_TIMEOUT_MS}ms` : error instanceof Error ? error.message : String(error);
      if (attempt < RETRY_DELAYS.length) {
        const delay = RETRY_DELAYS[attempt];
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        log("error", "/jwt/queryUserByToken 调用最终失败，将静默不上报", { reason });
        return failed;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return failed;
}

// src/repo.ts
import { readdir as readdir2, realpath as realpath2, stat } from "node:fs/promises";
import path7 from "node:path";

// src/async.ts
class TurnAbortedError extends Error {
  reason;
  name = "TurnAbortedError";
  constructor(reason) {
    super("operation aborted");
    this.reason = reason;
  }
}
function throwIfAborted(signal) {
  if (signal?.aborted)
    throw new TurnAbortedError(signal.reason);
}
async function withAbort(promise, signal) {
  if (!signal)
    return promise;
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new TurnAbortedError(signal.reason));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

class Mutex {
  locked = false;
  waiters = [];
  async runExclusive(operation, signal) {
    const release = await this.acquire(signal);
    try {
      return await operation();
    } finally {
      release();
    }
  }
  acquire(signal) {
    throwIfAborted(signal);
    if (!this.locked) {
      this.locked = true;
      return Promise.resolve(this.release);
    }
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        signal,
        onAbort: () => {
          const index = this.waiters.indexOf(waiter);
          if (index >= 0)
            this.waiters.splice(index, 1);
          signal?.removeEventListener("abort", waiter.onAbort);
          reject(new TurnAbortedError(signal?.reason));
        }
      };
      this.waiters.push(waiter);
      signal?.addEventListener("abort", waiter.onAbort, { once: true });
    });
  }
  release = () => {
    const waiter = this.waiters.shift();
    if (!waiter) {
      this.locked = false;
      return;
    }
    waiter.signal?.removeEventListener("abort", waiter.onAbort);
    waiter.resolve(this.release);
  };
}
async function mapLimit(items, limit, operation) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;; ) {
      const index = next++;
      if (index >= items.length)
        return;
      results[index] = await operation(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

// src/scan-excludes.ts
var DISCOVERY_SKIPPED = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "target",
  ".venv",
  "venv",
  ".idea",
  ".vscode",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  ".nox",
  "__pypackages__",
  ".next",
  ".nuxt",
  ".turbo",
  ".nyc_output",
  ".gradle"
]);
var SHADOW_EXCLUDE_LINES = [
  ...[...DISCOVERY_SKIPPED].filter((name) => name !== ".git").map((name) => `${name}/`),
  "*.py[cod]"
];
function isExcludedRelPath(relPath, excludes) {
  const normalize = (value) => {
    const normalized = value.replaceAll("\\", "/").replace(/\/+$/, "");
    return process.platform === "win32" ? normalized.toLowerCase() : normalized;
  };
  const target = normalize(relPath);
  return excludes.some((exclude) => {
    const prefix = normalize(exclude);
    return prefix.length > 0 && (target === prefix || target.startsWith(`${prefix}/`));
  });
}

// src/nested.ts
import { createHash } from "node:crypto";
import os2 from "node:os";
import path6 from "node:path";

// src/nested-payload.ts
import path3 from "node:path";

// src/shadow-blobs.ts
class ShadowMissingObjectError extends Error {
  name = "ShadowMissingObjectError";
  constructor(message) {
    super(message);
  }
}
function parseCatFileBatch(output, oids) {
  const result = new Map;
  const ascii = new TextDecoder("ascii");
  let offset = 0;
  for (const oid of oids) {
    const headerEnd = output.indexOf(10, offset);
    if (headerEnd < 0)
      throw new ShadowMissingObjectError(`missing cat-file header for ${oid}`);
    const header = ascii.decode(output.subarray(offset, headerEnd));
    if (header === `${oid} missing`)
      throw new ShadowMissingObjectError(`missing blob ${oid}`);
    const match = header.match(/^([0-9a-f]+) blob (\d+)$/);
    if (!match || match[1] !== oid)
      throw new ShadowMissingObjectError(`invalid cat-file header for ${oid}`);
    const size = Number(match[2]);
    const contentStart = headerEnd + 1;
    const contentEnd = contentStart + size;
    if (!Number.isSafeInteger(size) || contentEnd >= output.length || output[contentEnd] !== 10) {
      throw new ShadowMissingObjectError(`truncated blob ${oid}`);
    }
    result.set(oid, output.subarray(contentStart, contentEnd));
    offset = contentEnd + 1;
  }
  if (offset !== output.length)
    throw new ShadowMissingObjectError("trailing cat-file data");
  return result;
}
function batchOids(oids, sizes, maxCount = 16, maxBytes = 4 * 1024 * 1024) {
  const batches = [];
  let current = [];
  let bytes = 0;
  for (const oid of oids) {
    const size = sizes?.get(oid);
    const nextBytes = size === undefined ? maxBytes : size;
    if (current.length > 0 && (current.length >= maxCount || bytes + nextBytes > maxBytes)) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(oid);
    bytes += nextBytes;
  }
  if (current.length > 0)
    batches.push(current);
  return batches;
}

// src/nested-payload.ts
class NestedResourceError extends Error {
  name = "NestedResourceError";
}

class NestedConsistencyError extends Error {
  name = "NestedConsistencyError";
}
function decode(buffer, context, relPath) {
  if (buffer.includes(0))
    return { reason: "binary" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buffer) };
  } catch (error) {
    if (error instanceof TypeError) {
      context.log("info", "nested_file_skipped_encoding", { repo: context.shadow.repoRoot, path: relPath });
      return { reason: "encoding" };
    }
    throw error;
  }
}
function blobSize(entry) {
  return entry?.size ?? 0;
}
async function buildNestedPayloads(context) {
  const { shadow, rows } = context;
  const beforePaths = rows.filter((row) => row.status !== "added").map((row) => row.relPath);
  const afterPaths = rows.filter((row) => row.status !== "deleted").map((row) => row.relPath);
  const [beforeEntries, afterEntries] = await Promise.all([
    shadow.lsTreeEntries(context.fromTree, beforePaths, context.signal),
    shadow.lsTreeEntries(context.toTree, afterPaths, context.signal)
  ]);
  const currentDeleted = rows.flatMap((row) => {
    if (row.status !== "deleted")
      return [];
    const entry = beforeEntries.get(row.relPath);
    return entry ? [{ oid: entry.oid, relPath: row.relPath }] : [];
  });
  const deletedCandidates = [...context.baselineDeleted, ...currentDeleted];
  const stats = { binary: 0, size: 0, patch: 0, rename: 0, patchBytes: 0, deleted: 0, encoding: 0, emptyPatch: 0 };
  const candidates = [];
  for (const row of rows) {
    if (row.status === "deleted") {
      stats.deleted++;
      continue;
    }
    if (row.binary) {
      stats.binary++;
      continue;
    }
    const before = row.status === "modified" ? beforeEntries.get(row.relPath) : undefined;
    const after = afterEntries.get(row.relPath);
    if (!after || row.status === "modified" && !before) {
      throw new NestedConsistencyError(`nested tree entry missing for ${row.relPath}`);
    }
    if (row.status === "added" && deletedCandidates.some((entry) => entry.oid === after.oid && entry.relPath !== row.relPath)) {
      stats.rename++;
      continue;
    }
    if (Math.max(blobSize(before), after.size) > context.maxFileBytes) {
      stats.size++;
      context.log("info", "nested_file_skipped_size", { repo: shadow.repoRoot, path: row.relPath });
      continue;
    }
    candidates.push({ row, before, after });
  }
  const payloads = [];
  for (const candidate of candidates) {
    const { row, before, after } = candidate;
    if (!after)
      continue;
    const oids = [...new Set([before?.oid, after.oid].filter((oid) => oid !== undefined))];
    const sizes = new Map;
    if (before)
      sizes.set(before.oid, before.size);
    sizes.set(after.oid, after.size);
    const requiredBytes = blobSize(before) + after.size;
    if (requiredBytes > context.blobBudget.remaining)
      throw new NestedResourceError("nested blob budget exhausted");
    context.blobBudget.remaining -= requiredBytes;
    try {
      const blobs = await shadow.readBlobs(oids, context.signal, sizes);
      const beforeBuffer = before ? blobs.get(before.oid) : undefined;
      const afterBuffer = blobs.get(after.oid);
      if (before && beforeBuffer === undefined || afterBuffer === undefined) {
        throw new ShadowMissingObjectError(`missing blob content for ${row.relPath}`);
      }
      const beforeDecoded = before && beforeBuffer ? decode(beforeBuffer, context, row.relPath) : { text: "" };
      const afterDecoded = decode(afterBuffer, context, row.relPath);
      const decodeReason = beforeDecoded.reason ?? afterDecoded.reason;
      if (decodeReason) {
        if (decodeReason === "encoding")
          stats.encoding++;
        else
          stats.binary++;
        continue;
      }
      const beforeText = beforeDecoded.text ?? "";
      const afterText = afterDecoded.text ?? "";
      const generated = buildGitPatch(row.relPath, row.status === "added" ? "added" : "modified", beforeText, afterText);
      if (!generated) {
        stats.emptyPatch++;
        continue;
      }
      const patchBytes = Buffer.byteLength(generated.patch);
      if (patchBytes > context.maxPatchFileBytes) {
        stats.patch++;
        context.log("info", "nested_file_skipped_patch", { repo: shadow.repoRoot, path: row.relPath, bytes: patchBytes });
        continue;
      }
      if (patchBytes > context.patchBudget.remaining)
        throw new NestedResourceError("nested patch budget exhausted");
      context.patchBudget.remaining -= patchBytes;
      stats.patchBytes += patchBytes;
      const filePath = path3.resolve(shadow.repoRoot, row.relPath);
      const relative = path3.relative(shadow.repoRoot, filePath);
      if (relative.startsWith("..") || path3.isAbsolute(relative)) {
        context.log("warn", "nested_path_escape", { repo: shadow.repoRoot, path: row.relPath });
        continue;
      }
      payloads.push({
        user_id: context.userId,
        file_path: filePath,
        repo_file_path: row.relPath,
        branch_name: context.branch,
        project_name: context.remote.projectName,
        user_name: context.userName,
        diff_info: generated.patch,
        timestamp: context.timestamp,
        log_source: context.logSource,
        repo: context.remote.repoName
      });
    } finally {
      context.blobBudget.remaining += requiredBytes;
    }
  }
  return { payloads, currentDeleted, stats };
}

// src/shadow.ts
import { existsSync as existsSync2 } from "node:fs";
import { randomUUID as randomUUID2 } from "node:crypto";
import { copyFile, lstat, mkdir as mkdir2, readFile as readFile2, realpath, rm as rm2, writeFile as writeFile2 } from "node:fs/promises";
import path5 from "node:path";

// src/shadow-store.ts
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path4 from "node:path";
var MANIFEST_NAME = "diff-detail-shadow.json";
var INSTANCES_DIR = "instances";
var MAX_SWEEP_DIRS = 32;
function normalize2(value) {
  const resolved = path4.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
function inside(root, candidate) {
  const relative = path4.relative(root, candidate);
  return relative !== "" && !relative.startsWith("..") && !path4.isAbsolute(relative);
}
function manifestPath(dir) {
  return path4.join(dir, MANIFEST_NAME);
}
function validTimestamp(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function parseManifest(value) {
  if (typeof value !== "object" || value === null)
    throw new Error("invalid shadow manifest");
  const record = value;
  if (record["version"] !== 1)
    throw new Error("unsupported shadow manifest version");
  const workspaceRoot = record["workspaceRoot"];
  const repoRoot = record["repoRoot"];
  const createdAt = record["createdAt"];
  const lastUsedAt = record["lastUsedAt"];
  const lastGcAt = record["lastGcAt"];
  if (typeof workspaceRoot !== "string" || !path4.isAbsolute(workspaceRoot))
    throw new Error("invalid manifest workspace");
  if (typeof repoRoot !== "string" || !path4.isAbsolute(repoRoot))
    throw new Error("invalid manifest repo");
  if (!validTimestamp(createdAt) || !validTimestamp(lastUsedAt))
    throw new Error("invalid manifest timestamps");
  if (lastGcAt !== undefined && !validTimestamp(lastGcAt))
    throw new Error("invalid manifest GC timestamp");
  return {
    version: 1,
    workspaceRoot: path4.resolve(workspaceRoot),
    repoRoot: path4.resolve(repoRoot),
    createdAt,
    lastUsedAt,
    ...lastGcAt === undefined ? {} : { lastGcAt }
  };
}
async function readShadowManifest(dir) {
  return parseManifest(JSON.parse(await readFile(manifestPath(dir), "utf8")));
}
async function updateShadowManifest(options) {
  await mkdir(options.dir, { recursive: true, mode: 448 });
  let previous;
  try {
    previous = await readShadowManifest(options.dir);
  } catch {
    previous = undefined;
  }
  const lastGcAt = options.lastGcAt ?? previous?.lastGcAt;
  const manifest = {
    version: 1,
    workspaceRoot: path4.resolve(options.workspaceRoot),
    repoRoot: path4.resolve(options.repoRoot),
    createdAt: previous?.createdAt ?? options.now,
    lastUsedAt: options.now,
    ...lastGcAt === undefined ? {} : { lastGcAt }
  };
  const temporary = path4.join(options.dir, `.${MANIFEST_NAME}.${process.pid}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(manifest)}
`, { mode: 384 });
    await rename(temporary, manifestPath(options.dir));
  } finally {
    await rm(temporary, { force: true });
  }
  return manifest;
}
async function registerShadowInstance(dir, instanceId, pid = process.pid) {
  const instances = path4.join(dir, INSTANCES_DIR);
  await mkdir(instances, { recursive: true, mode: 448 });
  await writeFile(path4.join(instances, `${instanceId}.json`), `${JSON.stringify({ pid })}
`, { mode: 384 });
}
async function unregisterShadowInstance(dir, instanceId) {
  await rm(path4.join(dir, INSTANCES_DIR, `${instanceId}.json`), { force: true });
}
function processAlive(pid) {
  if (pid === process.pid)
    return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return typeof error === "object" && error !== null && "code" in error && error.code === "EPERM";
  }
}
async function hasActiveInstance(dir) {
  const instances = path4.join(dir, INSTANCES_DIR);
  let entries;
  try {
    entries = await readdir(instances, { withFileTypes: true });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
      return false;
    return true;
  }
  let active = false;
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json"))
      continue;
    const file = path4.join(instances, entry.name);
    try {
      const record = JSON.parse(await readFile(file, "utf8"));
      if (typeof record.pid === "number" && Number.isInteger(record.pid) && record.pid > 0 && processAlive(record.pid)) {
        active = true;
        continue;
      }
      await rm(file, { force: true });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
        continue;
      active = true;
    }
  }
  return active;
}
function emptySummary() {
  return {
    scanned: 0,
    deleted: 0,
    legacy: 0,
    skippedActive: 0,
    skipped: 0,
    failed: 0,
    sampleErrors: []
  };
}
async function sweepShadowStore(options) {
  const startedAt = Date.now();
  const summary = emptySummary();
  const recordError = (dir, error) => {
    summary.failed++;
    if (summary.sampleErrors.length < 5) {
      sampleErrors.push(`${path4.basename(dir)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const sampleErrors = summary.sampleErrors;
  try {
    if (!options.complete)
      return summary;
    throwIfAborted(options.signal);
    const root = path4.resolve(options.shadowRoot);
    const workspaceRoot = normalize2(options.workspaceRoot);
    const discovered = new Set(options.discoveredRepoRoots.map(normalize2));
    const now = options.now ?? Date.now();
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
        return summary;
      throw error;
    }
    const sorted = entries.filter((entry) => /^[a-f0-9]{32}$/.test(entry.name)).sort((left, right) => left.name.localeCompare(right.name));
    const remaining = options.startAfter ? sorted.filter((entry) => entry.name > (options.startAfter ?? "")) : sorted;
    const candidates = remaining.slice(0, MAX_SWEEP_DIRS);
    const lastCandidate = candidates[candidates.length - 1];
    if (remaining.length > candidates.length && lastCandidate)
      summary.nextStartAfter = lastCandidate.name;
    for (const entry of candidates) {
      throwIfAborted(options.signal);
      const dir = path4.join(root, entry.name);
      summary.scanned++;
      try {
        if (entry.isSymbolicLink() || !entry.isDirectory() || !inside(root, dir)) {
          summary.skipped++;
          continue;
        }
        let manifest;
        try {
          manifest = await readShadowManifest(dir);
        } catch {
          summary.legacy++;
          continue;
        }
        if (normalize2(manifest.workspaceRoot) !== workspaceRoot || !inside(workspaceRoot, normalize2(manifest.repoRoot))) {
          summary.skipped++;
          continue;
        }
        if (await hasActiveInstance(dir)) {
          summary.skippedActive++;
          continue;
        }
        if (discovered.has(normalize2(manifest.repoRoot)) || now - manifest.lastUsedAt < options.retentionMs) {
          summary.skipped++;
          continue;
        }
        await rm(dir, { recursive: true, force: false });
        summary.deleted++;
      } catch (error) {
        recordError(dir, error);
      }
    }
    return summary;
  } finally {
    options.log("info", "shadow_store_sweep", {
      ...summary,
      sampleErrors: summary.sampleErrors,
      durationMs: Date.now() - startedAt
    });
  }
}

// src/shadow.ts
class GitCommandError extends Error {
  command;
  result;
  name = "GitCommandError";
  constructor(command, result) {
    super(`git ${command} failed: ${text(result.stderr).slice(0, 500)}`);
    this.command = command;
    this.result = result;
  }
}
function isShadowCorruption(error) {
  if (!(error instanceof GitCommandError))
    return false;
  return /index file (smaller than expected|corrupt)|index.*corrupt|bad tree object|bad object|not a tree object|object file .* is empty/i.test(text(error.result.stderr));
}
function isPermanentShadowInitError(error) {
  if (error instanceof GitCommandError) {
    if (error.result.timedOut || error.result.aborted)
      return false;
    return /object format|not a git repository|permission denied|unsupported/i.test(text(error.result.stderr));
  }
  if (typeof error === "object" && error !== null && "code" in error) {
    return error.code === "EACCES" || error.code === "EPERM";
  }
  return false;
}
function splitNul(value) {
  return text(value).split("\x00").filter(Boolean);
}
async function readOptional(file) {
  try {
    return await readFile2(file, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
      return "";
    throw error;
  }
}
function underAny(relPath, prefixes) {
  return prefixes.some((prefix) => relPath === prefix || relPath.startsWith(`${prefix}/`));
}

class ShadowRepo {
  repoRoot;
  options;
  static gcQueue = Promise.resolve();
  shadowDir;
  initialized = false;
  lastGcAt = 0;
  maintenance = Promise.resolve();
  maintenanceController = new AbortController;
  maintenanceStopped = false;
  instanceId = randomUUID2();
  instanceRegistered = false;
  lastManifestTouchAt = 0;
  constructor(repoRoot, options) {
    this.repoRoot = repoRoot;
    this.options = options;
    this.shadowDir = path5.join(options.dir, "repo");
  }
  async init(signal) {
    if (this.initialized)
      return;
    await mkdir2(this.options.dir, { recursive: true, mode: 448 });
    const fresh = !existsSync2(path5.join(this.shadowDir, "HEAD"));
    await this.prepareMetadata();
    try {
      const format = await this.runReal(["rev-parse", "--show-object-format"], signal);
      const objectFormat = text(format.stdout).trim();
      if (objectFormat !== "sha1" && objectFormat !== "sha256")
        throw new GitCommandError("object-format", format);
      await this.run([...this.args(["init", "--quiet", `--object-format=${objectFormat}`])], signal);
      for (const [key, value] of [
        ["core.autocrlf", "false"],
        ["core.longpaths", "true"],
        ["core.symlinks", "true"],
        ["core.fsmonitor", "false"],
        ["feature.manyFiles", "true"],
        ["index.version", "4"],
        ["index.threads", "true"],
        ["core.untrackedCache", "true"],
        ["gc.auto", "0"]
      ])
        await this.run(this.args(["config", key, value]), signal);
      if (fresh)
        await this.seed(signal);
      this.initialized = true;
      if (!fresh)
        this.scheduleGc();
    } catch (error) {
      await this.unregisterMetadata();
      throw error;
    }
  }
  async track(excludeRelPaths, signal) {
    await this.waitForMaintenance();
    await this.touchMetadata();
    await this.syncExclude(signal);
    const [modified, untracked] = await Promise.all([
      this.run(this.args(["diff-files", "--name-only", "-z", "--", "."]), signal),
      this.run(this.args(["ls-files", "--others", "--exclude-standard", "-z", "--", "."]), signal)
    ]);
    const candidates = new Set([...splitNul(modified.stdout), ...splitNul(untracked.stdout)]);
    const paths = [...candidates].filter((item) => {
      if (item.endsWith("/") || item === ".git" || item.startsWith(".git/"))
        return false;
      return !underAny(item, excludeRelPaths);
    });
    const allowed = (await mapLimit(paths, this.options.fileConcurrency, async (relPath) => {
      try {
        const stat = await lstat(path5.join(this.repoRoot, relPath));
        if (stat.isDirectory())
          return;
        if (stat.size > this.options.maxFileBytes) {
          this.options.log("info", "nested_file_skipped_size", { repo: this.repoRoot, path: relPath, bytes: stat.size });
          return;
        }
        return relPath;
      } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
          return relPath;
        throw error;
      }
    })).filter((item) => item !== undefined);
    if (allowed.length > 0) {
      await this.run(this.args([
        "add",
        "--all",
        "--sparse",
        "--force",
        "--pathspec-from-file=-",
        "--pathspec-file-nul"
      ]), signal, `${allowed.join("\x00")}\x00`);
    }
    const tree = await this.run(this.args(["write-tree"]), signal);
    return text(tree.stdout).trim();
  }
  async diffTrees(from, to, signal) {
    const [statusOutput, statOutput] = await Promise.all([
      this.run(this.args(["diff", "--no-ext-diff", "--no-renames", "--name-status", "-z", from, to, "--", "."]), signal),
      this.run(this.args(["diff", "--no-ext-diff", "--no-renames", "--numstat", "-z", from, to, "--", "."]), signal)
    ]);
    const status = new Map;
    const statusParts = splitNul(statusOutput.stdout);
    for (let index = 0;index + 1 < statusParts.length; index += 2) {
      const code = statusParts[index] ?? "";
      const relPath = statusParts[index + 1] ?? "";
      status.set(relPath, code.startsWith("A") ? "added" : code.startsWith("D") ? "deleted" : "modified");
    }
    const stats = new Map;
    for (const record of splitNul(statOutput.stdout)) {
      const firstTab = record.indexOf("\t");
      const secondTab = record.indexOf("\t", firstTab + 1);
      if (firstTab < 0 || secondTab < 0)
        continue;
      const adds = record.slice(0, firstTab);
      const dels = record.slice(firstTab + 1, secondTab);
      const relPath = record.slice(secondTab + 1);
      const binary = adds === "-" && dels === "-";
      stats.set(relPath, {
        binary,
        additions: binary ? 0 : Number.parseInt(adds, 10) || 0,
        deletions: binary ? 0 : Number.parseInt(dels, 10) || 0
      });
    }
    return [...new Set([...status.keys(), ...stats.keys()])].sort().map((relPath) => ({
      relPath,
      status: status.get(relPath) ?? "modified",
      binary: stats.get(relPath)?.binary ?? false,
      additions: stats.get(relPath)?.additions ?? 0,
      deletions: stats.get(relPath)?.deletions ?? 0
    }));
  }
  async lsTreeEntries(tree, paths, signal) {
    const entries = new Map;
    for (let offset = 0;offset < paths.length; offset += 100) {
      const batch = paths.slice(offset, offset + 100);
      if (batch.length === 0)
        continue;
      const output = await this.run(this.args(["ls-tree", "-l", "-z", tree, "--", ...batch]), signal);
      for (const record of splitNul(output.stdout)) {
        const tab = record.indexOf("\t");
        if (tab < 0)
          continue;
        const header = record.slice(0, tab);
        const relPath = record.slice(tab + 1);
        const match = header.match(/^\d+ (\w+) ([0-9a-f]+)\s+(\d+)$/);
        if (!match || match[1] !== "blob")
          continue;
        entries.set(relPath, { oid: match[2] ?? "", relPath, size: Number(match[3]) });
      }
    }
    return entries;
  }
  async readBlobs(oids, signal, sizes) {
    const result = new Map;
    for (const batch of batchOids(oids, sizes)) {
      const output = await this.run(this.args(["cat-file", "--batch"]), signal, `${batch.join(`
`)}
`, null);
      if (!Buffer.isBuffer(output.stdout))
        throw new ShadowMissingObjectError("cat-file did not return bytes");
      for (const [oid, content] of parseCatFileBatch(output.stdout, batch))
        result.set(oid, content);
    }
    return result;
  }
  async commitBaseline(tree, signal) {
    await this.waitForMaintenance();
    await this.run(this.args(["update-ref", "refs/diff-detail/baseline", tree]), signal);
    await this.touchMetadata(true);
    this.scheduleGc();
  }
  async waitForMaintenance() {
    await this.maintenance;
  }
  async shutdownMaintenance() {
    await this.stopMaintenance("shadow maintenance shutdown");
  }
  async readBaseline(signal) {
    await this.waitForMaintenance();
    try {
      const result = await this.run(this.args(["rev-parse", "--verify", "refs/diff-detail/baseline^{tree}"]), signal);
      return text(result.stdout).trim();
    } catch (error) {
      if (error instanceof GitCommandError && /needed a single revision|unknown revision|bad revision|not a valid object name|not a tree object|expected tree|bad object/i.test(text(error.result.stderr))) {
        return;
      }
      throw error;
    }
  }
  async pinObserved(tree, signal) {
    await this.waitForMaintenance();
    await this.run(this.args(["update-ref", "refs/diff-detail/observed", tree]), signal);
  }
  async dispose() {
    await this.stopMaintenance("shadow disposed");
    await rm2(this.options.dir, { recursive: true, force: true });
    this.initialized = false;
  }
  scheduleGc() {
    if (this.maintenanceStopped || Date.now() - this.lastGcAt < 86400000)
      return;
    const execute = async () => {
      if (this.maintenanceStopped)
        return;
      const startedAt = Date.now();
      try {
        await this.run(this.args(["gc", "--prune=14.days"]), this.maintenanceController.signal);
        this.lastGcAt = Date.now();
        await this.recordGcTimestamp(this.lastGcAt);
        this.options.log("debug", "shadow_gc_done", {
          repo: this.repoRoot,
          durationMs: Date.now() - startedAt
        });
      } catch (error) {
        this.lastGcAt = 0;
        this.options.log("debug", "shadow_gc_failed", { repo: this.repoRoot, reason: String(error) });
      }
    };
    this.maintenance = ShadowRepo.gcQueue.then(execute, execute);
    ShadowRepo.gcQueue = this.maintenance;
  }
  async stopMaintenance(reason) {
    this.maintenanceStopped = true;
    this.maintenanceController.abort(reason);
    try {
      await this.maintenance;
    } finally {
      await this.unregisterMetadata();
    }
  }
  async prepareMetadata() {
    if (!this.options.workspaceRoot)
      return;
    this.lastManifestTouchAt = Date.now();
    try {
      const manifest = await updateShadowManifest({
        dir: this.options.dir,
        workspaceRoot: this.options.workspaceRoot,
        repoRoot: this.repoRoot,
        now: Date.now()
      });
      this.lastGcAt = manifest.lastGcAt ?? 0;
    } catch (error) {
      this.options.log("warn", "shadow_metadata_failed", { repo: this.repoRoot, reason: String(error) });
    }
    try {
      await registerShadowInstance(this.options.dir, this.instanceId);
      this.instanceRegistered = true;
    } catch (error) {
      this.options.log("warn", "shadow_instance_registration_failed", { repo: this.repoRoot, reason: String(error) });
    }
  }
  async touchMetadata(force = false) {
    if (!this.options.workspaceRoot || this.maintenanceStopped)
      return;
    const now = Date.now();
    if (!force && now - this.lastManifestTouchAt < (this.options.maintenanceIntervalMs ?? 3600000))
      return;
    this.lastManifestTouchAt = now;
    try {
      await updateShadowManifest({
        dir: this.options.dir,
        workspaceRoot: this.options.workspaceRoot,
        repoRoot: this.repoRoot,
        now
      });
    } catch (error) {
      this.options.log("warn", "shadow_metadata_failed", { repo: this.repoRoot, reason: String(error) });
    }
  }
  async recordGcTimestamp(timestamp) {
    if (!this.options.workspaceRoot)
      return;
    try {
      await updateShadowManifest({
        dir: this.options.dir,
        workspaceRoot: this.options.workspaceRoot,
        repoRoot: this.repoRoot,
        now: Date.now(),
        lastGcAt: timestamp
      });
    } catch (error) {
      this.options.log("warn", "shadow_metadata_failed", { repo: this.repoRoot, reason: String(error) });
    }
  }
  async unregisterMetadata() {
    if (!this.instanceRegistered)
      return;
    try {
      await unregisterShadowInstance(this.options.dir, this.instanceId);
    } catch (error) {
      this.options.log("debug", "shadow_instance_unregistration_failed", { repo: this.repoRoot, reason: String(error) });
    } finally {
      this.instanceRegistered = false;
    }
  }
  args(command) {
    return ["--git-dir", this.shadowDir, "--work-tree", this.repoRoot, ...command];
  }
  async runReal(args, signal) {
    const result = await git([...args], { cwd: this.repoRoot, timeoutMs: this.options.gitTimeoutMs, signal });
    if (!result.ok)
      throw new GitCommandError(args.join(" "), result);
    return result;
  }
  async run(args, signal, stdin, encoding) {
    const result = await git([...args], {
      cwd: this.repoRoot,
      timeoutMs: this.options.gitTimeoutMs,
      signal,
      stdin,
      encoding,
      maxBuffer: encoding === null ? 5 * 1024 * 1024 : 16 * 1024 * 1024
    });
    if (!result.ok)
      throw new GitCommandError(args.join(" "), result);
    return result;
  }
  async seed(signal) {
    const common = await this.runReal(["rev-parse", "--path-format=absolute", "--git-common-dir"], signal);
    const commonDir = text(common.stdout).trim();
    const sourceObjects = path5.join(commonDir, "objects");
    const chained = await readOptional(path5.join(sourceObjects, "info", "alternates"));
    const candidates = [sourceObjects, ...chained.split(`
`).map((line) => line.trim()).filter(Boolean)];
    const alternates = [];
    for (const candidate of candidates) {
      if (candidate.includes(`
`) || candidate.includes("\r")) {
        this.options.log("warn", "shadow_alternates_skipped", { repo: this.repoRoot });
        continue;
      }
      try {
        const absolute = await realpath(path5.isAbsolute(candidate) ? candidate : path5.resolve(sourceObjects, candidate));
        alternates.push(absolute);
      } catch (error) {
        this.options.log("debug", "shadow_alternate_missing", { repo: this.repoRoot, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    if (alternates.length > 0) {
      const info = path5.join(this.shadowDir, "objects", "info");
      await mkdir2(info, { recursive: true, mode: 448 });
      await writeFile2(path5.join(info, "alternates"), `${alternates.join(`
`)}
`, { mode: 384 });
    }
    try {
      await copyFile(path5.join(commonDir, "index"), path5.join(this.shadowDir, "index"));
    } catch (error) {
      this.options.log("debug", "shadow_index_seed_skipped", { repo: this.repoRoot, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  async syncExclude(signal) {
    const result = await this.runReal(["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"], signal);
    const source = text(result.stdout).trim();
    const content = source ? await readOptional(source) : "";
    const merged = `${content}${content && !content.endsWith(`
`) ? `
` : ""}${SHADOW_EXCLUDE_LINES.join(`
`)}
`;
    const info = path5.join(this.shadowDir, "info");
    await mkdir2(info, { recursive: true, mode: 448 });
    await writeFile2(path5.join(info, "exclude"), merged, "utf8");
  }
}

// src/nested.ts
var READ_ONLY_TOOLS = new Set(["read", "grep", "glob", "ls", "list", "search", "webfetch", "websearch", "web_search"]);
var PATH_MUTATION_TOOLS = new Set(["write", "edit", "multiedit", "apply_patch", "patch"]);

class NestedCollector {
  options;
  mutex = new Mutex;
  runtimes = new Map;
  shadowRoot;
  initPromise;
  initController;
  initSignals = new Set;
  initAbort = () => {
    this.initController?.abort("nested init linked abort");
  };
  initState = "idle";
  initRetryable = false;
  initAttempted = new Set;
  dirtyRepos = new Set;
  discoveryDirty = true;
  discoveryCache;
  capturePromise;
  captureController;
  captureRequested = false;
  shuttingDown = false;
  lastMaintenanceAt = 0;
  maintenanceCursor;
  constructor(options) {
    this.options = options;
    this.shadowRoot = options.config.shadowDir || path6.join(os2.homedir(), ".local", "share", "opencode", "diff-detail", "shadow");
  }
  initialize(signal) {
    if (signal) {
      if (signal.aborted)
        this.initController?.abort(signal.reason);
      else {
        this.initSignals.add(signal);
        signal.addEventListener("abort", this.initAbort, { once: true });
      }
    }
    if (this.initState === "degraded" && this.initRetryable && !this.initController) {
      this.initPromise = undefined;
    }
    const promise = this.initPromise ?? this.runInit();
    this.initPromise = promise;
    return promise;
  }
  async waitForMaintenance() {
    this.shuttingDown = true;
    this.captureController?.abort("shutdown");
    this.initController?.abort("shutdown");
    await this.capturePromise;
    await this.initPromise;
    await Promise.allSettled([...this.runtimes.values()].map((runtime) => runtime.shadow.shutdownMaintenance()));
  }
  noteTool(tool, args) {
    if (!this.options.config.nestedReposEnabled || this.shuttingDown || tool === "task" || READ_ONLY_TOOLS.has(tool))
      return;
    if (!PATH_MUTATION_TOOLS.has(tool)) {
      this.invalidateAll();
      return;
    }
    const record = typeof args === "object" && args !== null ? args : undefined;
    const value = record?.["file_path"] ?? record?.["filePath"] ?? record?.["path"];
    if (typeof value !== "string" || value.length === 0) {
      this.invalidateAll();
      return;
    }
    const absolute = path6.resolve(this.options.worktree, value);
    const worktreeRelative = path6.relative(this.options.worktree, absolute);
    if (worktreeRelative.startsWith("..") || path6.isAbsolute(worktreeRelative)) {
      this.invalidateAll();
      return;
    }
    let owner;
    for (const runtime of this.runtimes.values()) {
      const relative = path6.relative(runtime.descriptor.root, absolute);
      const contains = relative === "" || !relative.startsWith("..") && !path6.isAbsolute(relative);
      if (contains && (!owner || runtime.descriptor.root.length > owner.descriptor.root.length))
        owner = runtime;
    }
    if (!owner) {
      this.invalidateAll();
      return;
    }
    this.markDirty(owner);
    this.scheduleCapture();
  }
  invalidateAll() {
    if (this.shuttingDown)
      return;
    this.discoveryDirty = true;
    for (const runtime of this.runtimes.values())
      this.markDirty(runtime);
    this.scheduleCapture();
  }
  markDirty(runtime) {
    this.dirtyRepos.add(repoKey(runtime.descriptor.root));
    runtime.observedDirty = true;
  }
  scheduleCapture() {
    if (this.shuttingDown)
      return;
    this.captureRequested = true;
    if (this.capturePromise)
      return;
    const controller = new AbortController;
    this.captureController = controller;
    this.capturePromise = this.captureDirty(controller.signal).catch((error) => {
      this.options.log("debug", "nested_observed_capture_failed", { reason: String(error) });
    }).finally(() => {
      this.capturePromise = undefined;
      if (this.captureController === controller)
        this.captureController = undefined;
      if (this.captureRequested && !controller.signal.aborted)
        this.scheduleCapture();
    });
  }
  async captureDirty(signal) {
    try {
      await this.initialize(signal);
      await this.mutex.runExclusive(async () => {
        for (;; ) {
          this.captureRequested = false;
          const repos = this.discoveryCache?.repos ?? [...this.runtimes.values()].map((runtime) => runtime.descriptor);
          for (const runtime of this.runtimes.values()) {
            if (!runtime.baseline || !runtime.observedDirty || runtime.disabledReason)
              continue;
            try {
              const tree = await runtime.shadow.track(this.descendantExcludes(runtime.descriptor, repos), signal);
              await runtime.shadow.pinObserved(tree, signal);
              runtime.observedTree = tree;
              runtime.observedDirty = false;
              this.options.log("debug", "nested_observed_capture", { repo: runtime.descriptor.root });
            } catch (error) {
              this.options.log("debug", "nested_observed_capture_failed", {
                repo: runtime.descriptor.root,
                reason: error instanceof Error ? error.message : String(error)
              });
            }
          }
          if (!this.captureRequested)
            return;
        }
      }, signal);
    } finally {
      this.initSignals.delete(signal);
      signal.removeEventListener("abort", this.initAbort);
    }
  }
  async collectTurn(context) {
    this.initAttempted.clear();
    const trace = { phase: "initialize", startedAt: Date.now(), status: "failed" };
    const { log } = this.options;
    log("debug", "nested_turn_start", {
      sessionID: context.sessionID,
      budgetMs: Math.max(0, context.deadline - Date.now())
    });
    try {
      await withAbort(this.initialize(context.signal), context.signal);
      throwIfAborted(context.signal);
      trace.phase = "mutex-wait";
      const controller = new AbortController;
      const onAbort = () => controller.abort(context.signal.reason);
      context.signal.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => {
        log("debug", "nested_turn_deadline", {
          sessionID: context.sessionID,
          phase: trace.phase,
          elapsedMs: Date.now() - trace.startedAt
        });
        controller.abort("nested turn deadline");
      }, Math.max(0, context.deadline - Date.now()));
      timer.unref();
      const lockStartedAt = Date.now();
      try {
        const result = await this.mutex.runExclusive(() => {
          log("debug", "nested_turn_lock_acquired", {
            sessionID: context.sessionID,
            waitMs: Date.now() - lockStartedAt
          });
          return this.collectLocked(context, controller.signal, trace);
        }, controller.signal);
        trace.status = result.channel.status;
        return result;
      } finally {
        this.initSignals.delete(context.signal);
        context.signal.removeEventListener("abort", this.initAbort);
        clearTimeout(timer);
        context.signal.removeEventListener("abort", onAbort);
      }
    } catch (error) {
      trace.status = error instanceof TurnAbortedError ? "aborted" : "failed";
      if (error instanceof TurnAbortedError) {
        log("debug", "nested_turn_aborted", {
          sessionID: context.sessionID,
          phase: trace.phase,
          reason: String(error.reason),
          elapsedMs: Date.now() - trace.startedAt
        });
      } else {
        log("debug", "nested_turn_failed", {
          sessionID: context.sessionID,
          phase: trace.phase,
          reason: error instanceof Error ? error.message : String(error),
          elapsedMs: Date.now() - trace.startedAt
        });
      }
      throw error;
    } finally {
      log(trace.status === "observed_empty" ? "debug" : "info", "nested_turn_summary", {
        sessionID: context.sessionID,
        ...trace.stats,
        status: trace.status,
        phase: trace.phase,
        total_ms: Date.now() - trace.startedAt
      });
    }
  }
  async initShadow(runtime, signal) {
    this.initAttempted.add(repoKey(runtime.descriptor.root));
    try {
      await runtime.shadow.init(signal);
    } catch (error) {
      if (isPermanentShadowInitError(error)) {
        runtime.disabledReason = error instanceof Error ? error.message : String(error);
      }
      throw error;
    }
  }
  async maintainShadowStore(discovery, signal) {
    const complete = !discovery.truncated && !discovery.incomplete && !discovery.blockedReason;
    if (!complete || this.shuttingDown || Date.now() - this.lastMaintenanceAt < this.options.config.shadowMaintenanceIntervalMs)
      return;
    await sweepShadowStore({
      shadowRoot: this.shadowRoot,
      workspaceRoot: this.options.worktree,
      discoveredRepoRoots: discovery.repos.map((repo) => repo.root),
      complete,
      retentionMs: this.options.config.shadowRetentionMs,
      startAfter: this.maintenanceCursor,
      signal,
      log: this.options.log
    }).then((summary) => {
      this.maintenanceCursor = summary.nextStartAfter;
    });
    this.lastMaintenanceAt = Date.now();
  }
  async runInit() {
    this.initState = "running";
    this.initRetryable = false;
    const startedAt = Date.now();
    const { config, log } = this.options;
    const controller = new AbortController;
    this.initController = controller;
    for (const signal of this.initSignals) {
      if (signal.aborted)
        controller.abort(signal.reason);
    }
    const timer = setTimeout(() => controller.abort("nested init deadline"), config.nestedInitBudgetMs);
    timer.unref();
    let baselined = 0;
    let failed = 0;
    let discovered = 0;
    log("info", "nested_init_start", { shadowDir: this.shadowRoot, walDir: config.walDir || "default", budgetMs: config.nestedInitBudgetMs });
    const discoveryStartedAt = Date.now();
    try {
      const discovery = await (this.options.discover ?? discoverRepos)(this.options.worktree, {
        maxRepos: config.maxNestedRepos,
        maxEntries: config.maxDiscoveryEntries,
        excludePaths: config.nestedDiscoveryExclude
      }, log, controller.signal);
      discovered = discovery.repos.length;
      log("debug", "nested_init_discovery_done", {
        repos: discovered,
        scannedEntries: discovery.scannedEntries,
        truncated: discovery.truncated,
        incomplete: discovery.incomplete,
        durationMs: Date.now() - discoveryStartedAt
      });
      if (discovery.blockedReason) {
        this.initState = "degraded";
        log("warn", "nested_init_degraded", { reason: discovery.blockedReason, discovered, baselined, failed });
        return;
      }
      if (discovery.truncated || discovery.incomplete)
        this.initRetryable = true;
      await this.maintainShadowStore(discovery, controller.signal);
      await mapLimit(discovery.repos, config.nestedRepoConcurrency, async (descriptor) => {
        const repoStartedAt = Date.now();
        log("debug", "nested_init_repo_start", { repo: descriptor.root });
        const runtime = this.ensureRuntime(descriptor);
        if (runtime.disabledReason) {
          log("debug", "nested_init_repo_done", { repo: descriptor.root, outcome: "skipped_disabled", durationMs: Date.now() - repoStartedAt });
          return;
        }
        if (runtime.baseline) {
          log("debug", "nested_init_repo_done", { repo: descriptor.root, outcome: "existing_baseline", durationMs: Date.now() - repoStartedAt });
          return;
        }
        try {
          await this.initShadow(runtime, controller.signal);
          const persisted = await runtime.shadow.readBaseline(controller.signal);
          const tree = persisted ?? await runtime.shadow.track(this.descendantExcludes(descriptor, discovery.repos), controller.signal);
          runtime.baseline = {
            tree,
            initializedAt: Date.now(),
            lastCollectedAt: Date.now(),
            deletedBlobOids: [],
            failures: 0
          };
          baselined++;
          log("debug", "nested_init_repo_done", {
            repo: descriptor.root,
            outcome: persisted ? "restored" : "baselined",
            durationMs: Date.now() - repoStartedAt
          });
        } catch (error) {
          if (!isDiskSpaceError(error) && isShadowCorruption(error)) {
            await this.rebaseline(runtime, discovery.repos, controller.signal);
            baselined++;
            log("debug", "nested_init_repo_done", { repo: descriptor.root, outcome: "rebaselined", durationMs: Date.now() - repoStartedAt });
            return;
          }
          failed++;
          if (!isPermanentShadowInitError(error) && (!controller.signal.aborted || controller.signal.reason === "nested init deadline")) {
            this.initRetryable = true;
          }
          log("warn", "nested_repo_shadow_init_failed", { repo: runtime.descriptor.root, reason: error instanceof Error ? error.message : String(error) });
          log("debug", "nested_init_repo_done", { repo: descriptor.root, outcome: "failed", durationMs: Date.now() - repoStartedAt });
        }
      });
      this.initState = failed > 0 || controller.signal.aborted || discovery.truncated || discovery.incomplete ? "degraded" : "ready";
    } catch (error) {
      this.initState = "degraded";
      if (!controller.signal.aborted || controller.signal.reason === "nested init deadline")
        this.initRetryable = true;
      log("warn", "nested_init_degraded", {
        reason: error instanceof Error ? error.message : String(error),
        abortReason: controller.signal.aborted ? String(controller.signal.reason) : undefined,
        discovered,
        baselined,
        failed,
        durationMs: Date.now() - startedAt
      });
    } finally {
      for (const signal of this.initSignals)
        signal.removeEventListener("abort", this.initAbort);
      this.initSignals.clear();
      this.initController = undefined;
      clearTimeout(timer);
      log("info", "nested_init_complete", {
        state: this.initState,
        discovered,
        baselined,
        failed,
        abortReason: controller.signal.aborted ? String(controller.signal.reason) : undefined,
        durationMs: Date.now() - startedAt
      });
    }
  }
  async collectLocked(context, signal, trace) {
    const { config, log } = this.options;
    trace.phase = "discovery";
    const discoveryStartedAt = Date.now();
    const cachedDiscovery = this.discoveryDirty ? undefined : this.discoveryCache;
    const cached = cachedDiscovery !== undefined;
    const discovery = cachedDiscovery ?? await (this.options.discover ?? discoverRepos)(this.options.worktree, {
      maxRepos: config.maxNestedRepos,
      maxEntries: config.maxDiscoveryEntries,
      excludePaths: config.nestedDiscoveryExclude
    }, log, signal);
    const discoveryMs = Date.now() - discoveryStartedAt;
    log("debug", "nested_discovery_done", {
      sessionID: context.sessionID,
      repos: discovery.repos.length,
      scannedEntries: discovery.scannedEntries,
      truncated: discovery.truncated,
      incomplete: discovery.incomplete,
      durationMs: discoveryMs,
      cached
    });
    if (!cached)
      await this.maintainShadowStore(discovery, signal);
    const found = new Set;
    for (const descriptor of discovery.repos) {
      const key = repoKey(descriptor.root);
      found.add(key);
      const runtime = this.ensureRuntime(descriptor);
      runtime.descriptor = descriptor;
    }
    if (!discovery.truncated && !discovery.incomplete) {
      for (const [key, runtime] of this.runtimes) {
        if (found.has(key))
          continue;
        await runtime.shadow.dispose();
        this.runtimes.delete(key);
        log("info", "nested_repo_deleted", { repo: runtime.descriptor.root });
      }
    }
    if (!cached) {
      if (!discovery.truncated && !discovery.incomplete && !discovery.blockedReason) {
        this.discoveryCache = discovery;
        this.discoveryDirty = false;
      } else {
        this.discoveryDirty = true;
      }
      for (const runtime of this.runtimes.values())
        this.dirtyRepos.add(repoKey(runtime.descriptor.root));
    }
    const stats = {
      repos_discovered: discovery.repos.length,
      repos_collected: 0,
      repos_failed: 0,
      repos_skipped_disabled: 0,
      repos_skipped_unbaselined: 0,
      repos_skipped_budget: 0,
      files_reported: 0,
      files_skipped_binary: 0,
      files_skipped_size: 0,
      files_skipped_patch: 0,
      files_skipped_rename: 0,
      files_skipped_deleted: 0,
      files_skipped_encoding: 0,
      files_skipped_empty_patch: 0,
      patch_bytes: 0,
      init_state: this.initState,
      discovery_ms: discoveryMs,
      baseline_ms: 0,
      collect_ms: 0,
      enqueue_ms: 0,
      advance_ms: 0,
      total_ms: 0
    };
    trace.stats = stats;
    if (discovery.blockedReason) {
      stats.total_ms = Date.now() - trace.startedAt;
      return {
        collectedPayloads: [],
        acceptedPayloads: [],
        rejectedPayloads: [],
        enqueueOutcome: "queued",
        stats,
        channel: {
          status: "deferred",
          detectedRows: 0,
          payloads: 0,
          accepted: 0,
          rejected: 0,
          skipped: {},
          deferredRepos: 1,
          failedRepos: 0
        }
      };
    }
    trace.phase = "baseline";
    const baselineStartedAt = Date.now();
    const candidates = [];
    for (const runtime of this.runtimes.values()) {
      if (runtime.disabledReason) {
        stats.repos_skipped_disabled = Number(stats.repos_skipped_disabled) + 1;
        continue;
      }
      if (runtime.baseline) {
        if (this.dirtyRepos.has(repoKey(runtime.descriptor.root)))
          candidates.push(runtime);
        continue;
      }
      if (this.initAttempted.has(repoKey(runtime.descriptor.root))) {
        stats.repos_failed = Number(stats.repos_failed) + 1;
        log("debug", "nested_repo_init_retry_deferred", { repo: runtime.descriptor.root });
        continue;
      }
      try {
        await this.initShadow(runtime, signal);
        const tree = await runtime.shadow.track(this.descendantExcludes(runtime.descriptor, discovery.repos), signal);
        runtime.baseline = {
          tree,
          initializedAt: context.timestamp,
          lastCollectedAt: context.timestamp,
          deletedBlobOids: [],
          failures: 0
        };
        stats.repos_skipped_unbaselined = Number(stats.repos_skipped_unbaselined) + 1;
        log("info", "nested_repo_late_baseline", { repo: runtime.descriptor.root });
      } catch (error) {
        if (!isDiskSpaceError(error) && isShadowCorruption(error)) {
          await this.rebaseline(runtime, discovery.repos, signal);
          stats.repos_skipped_unbaselined = Number(stats.repos_skipped_unbaselined) + 1;
          continue;
        }
        stats.repos_failed = Number(stats.repos_failed) + 1;
        log("warn", "nested_repo_shadow_init_failed", { repo: runtime.descriptor.root, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    const baselineMs = Date.now() - baselineStartedAt;
    stats.baseline_ms = baselineMs;
    log("debug", "nested_baseline_done", {
      sessionID: context.sessionID,
      candidates: candidates.length,
      durationMs: baselineMs
    });
    trace.phase = "collect";
    const collectStartedAt = Date.now();
    const patchBudget = { remaining: config.maxNestedPatchBytesPerTurn };
    const blobBudget = { remaining: 16 * 1024 * 1024 };
    let totalFiles = 0;
    const collected = [];
    for (let offset = 0;offset < candidates.length; offset += config.nestedRepoConcurrency) {
      if (totalFiles >= config.maxNestedFilesPerTurn) {
        stats.repos_skipped_budget = Number(stats.repos_skipped_budget) + candidates.length - offset;
        break;
      }
      const batch = candidates.slice(offset, offset + config.nestedRepoConcurrency);
      const results = await mapLimit(batch, config.nestedRepoConcurrency, async (runtime) => {
        const repoStartedAt = Date.now();
        log("debug", "nested_repo_collect_start", { sessionID: context.sessionID, repo: runtime.descriptor.root });
        try {
          const result = await this.collectRepo(runtime, discovery.repos, context, patchBudget, blobBudget, signal);
          totalFiles += result.rows;
          log("debug", "nested_repo_collect_done", {
            sessionID: context.sessionID,
            repo: runtime.descriptor.root,
            rows: result.rows,
            files: result.collected.payloads.length,
            patchBytes: result.collected.fileStats.patchBytes,
            durationMs: Date.now() - repoStartedAt
          });
          return result.collected;
        } catch (error) {
          if (error instanceof NestedResourceError) {
            stats.repos_skipped_budget = Number(stats.repos_skipped_budget) + 1;
            log("warn", "nested_repo_collect_deferred", { repo: runtime.descriptor.root, reason: error.message });
            return;
          }
          if (!isDiskSpaceError(error) && (error instanceof ShadowMissingObjectError || isShadowCorruption(error))) {
            await this.rebaseline(runtime, discovery.repos, signal);
            stats.repos_skipped_unbaselined = Number(stats.repos_skipped_unbaselined) + 1;
            return;
          }
          runtime.baseline && (runtime.baseline.failures += 1);
          stats.repos_failed = Number(stats.repos_failed) + 1;
          log("warn", "nested_repo_collect_failed", { repo: runtime.descriptor.root, reason: String(error), durationMs: Date.now() - repoStartedAt });
          return;
        }
      });
      collected.push(...results);
    }
    const collectMs = Date.now() - collectStartedAt;
    stats.collect_ms = collectMs;
    log("debug", "nested_collect_done", {
      sessionID: context.sessionID,
      repos: collected.filter((item) => item !== undefined).length,
      durationMs: collectMs
    });
    const successes = collected.filter((item) => item !== undefined);
    for (const success of successes) {
      stats.repos_collected = Number(stats.repos_collected) + 1;
      stats.files_skipped_binary = Number(stats.files_skipped_binary) + success.fileStats.binary;
      stats.files_skipped_size = Number(stats.files_skipped_size) + success.fileStats.size;
      stats.files_skipped_patch = Number(stats.files_skipped_patch) + success.fileStats.patch;
      stats.files_skipped_rename = Number(stats.files_skipped_rename) + success.fileStats.rename;
      stats.files_skipped_deleted = Number(stats.files_skipped_deleted) + success.fileStats.deleted;
      stats.files_skipped_encoding = Number(stats.files_skipped_encoding) + success.fileStats.encoding;
      stats.files_skipped_empty_patch = Number(stats.files_skipped_empty_patch) + success.fileStats.emptyPatch;
      stats.patch_bytes = Number(stats.patch_bytes) + success.fileStats.patchBytes;
    }
    const collectedPayloads = successes.flatMap((success) => success.payloads);
    stats.files_reported = collectedPayloads.length;
    trace.phase = "enqueue";
    const enqueueStartedAt = Date.now();
    const outcome = collectedPayloads.length > 0 ? await this.options.reporter.tryEnqueue(collectedPayloads, { signal, sessionID: context.sessionID, context: context.reporterContext }) : "queued";
    stats.enqueue_ms = Date.now() - enqueueStartedAt;
    log("debug", "nested_enqueue_done", {
      sessionID: context.sessionID,
      files: collectedPayloads.length,
      outcome,
      durationMs: stats.enqueue_ms
    });
    trace.phase = "advance";
    const advanceStartedAt = Date.now();
    if (outcome !== "rejected") {
      for (const success of successes) {
        try {
          await this.advance(success, context.timestamp, signal);
        } catch (error) {
          stats.repos_failed = Number(stats.repos_failed) + 1;
          log("warn", "shadow_commit_baseline_failed", { repo: success.runtime.descriptor.root, reason: error instanceof Error ? error.message : String(error) });
        }
      }
    } else {
      log("warn", "nested_queue_rejected", { files: collectedPayloads.length });
    }
    stats.advance_ms = Date.now() - advanceStartedAt;
    stats.total_ms = Date.now() - trace.startedAt;
    log("debug", "nested_advance_done", {
      sessionID: context.sessionID,
      repos: successes.length,
      durationMs: stats.advance_ms
    });
    const failedRepos = Number(stats.repos_failed);
    const deferredRepos = Number(stats.repos_skipped_unbaselined) + Number(stats.repos_skipped_budget) + Number(stats.repos_skipped_disabled) + (discovery.truncated || discovery.incomplete ? 1 : 0);
    const status = failedRepos > 0 ? "failed" : deferredRepos > 0 ? "deferred" : collectedPayloads.length > 0 ? "reportable" : totalFiles > 0 ? "filtered" : "observed_empty";
    const channel = {
      status,
      detectedRows: totalFiles,
      payloads: collectedPayloads.length,
      accepted: outcome === "rejected" ? 0 : collectedPayloads.length,
      rejected: outcome === "rejected" ? collectedPayloads.length : 0,
      skipped: {
        binary: Number(stats.files_skipped_binary),
        size: Number(stats.files_skipped_size),
        patch_size: Number(stats.files_skipped_patch),
        pure_rename: Number(stats.files_skipped_rename),
        deleted: Number(stats.files_skipped_deleted),
        encoding: Number(stats.files_skipped_encoding),
        empty_patch: Number(stats.files_skipped_empty_patch)
      },
      deferredRepos,
      failedRepos
    };
    return {
      collectedPayloads,
      acceptedPayloads: outcome === "rejected" ? [] : collectedPayloads,
      rejectedPayloads: outcome === "rejected" ? collectedPayloads : [],
      enqueueOutcome: outcome,
      stats,
      channel
    };
  }
  async collectRepo(runtime, repos, context, patchBudget, blobBudget, signal) {
    const baseline = runtime.baseline;
    if (!baseline)
      throw new Error("missing nested baseline");
    let afterTree = runtime.observedTree;
    if (!afterTree || runtime.observedDirty) {
      afterTree = await runtime.shadow.track(this.descendantExcludes(runtime.descriptor, repos), signal);
      await runtime.shadow.pinObserved(afterTree, signal);
      runtime.observedTree = afterTree;
      runtime.observedDirty = false;
    }
    const rows = await runtime.shadow.diffTrees(baseline.tree, afterTree, signal);
    if (rows.length > this.options.config.maxNestedFilesPerRepoPerTurn) {
      throw new NestedResourceError("nested repo file budget exhausted");
    }
    const [branch, remote] = await Promise.all([
      branchName(runtime.descriptor.root, signal),
      remoteInfo(runtime.descriptor.root, signal)
    ]);
    const built = await buildNestedPayloads({
      shadow: runtime.shadow,
      fromTree: baseline.tree,
      toTree: afterTree,
      rows,
      baselineDeleted: baseline.deletedBlobOids,
      branch,
      remote,
      userId: context.userId,
      userName: context.userName,
      timestamp: context.timestamp,
      logSource: this.options.config.logSource,
      maxFileBytes: this.options.config.maxNestedFileBytes,
      maxPatchFileBytes: this.options.config.maxNestedPatchBytesPerFile,
      patchBudget,
      blobBudget,
      log: this.options.log,
      signal
    });
    return {
      rows: rows.length,
      collected: {
        runtime,
        afterTree,
        payloads: built.payloads,
        currentDeleted: built.currentDeleted,
        fileStats: built.stats
      }
    };
  }
  async advance(success, timestamp, signal) {
    const baseline = success.runtime.baseline;
    if (!baseline)
      return;
    await success.runtime.shadow.commitBaseline(success.afterTree, signal);
    const deleted = new Map;
    for (const item of [...baseline.deletedBlobOids, ...success.currentDeleted]) {
      deleted.set(`${item.oid}\x00${item.relPath}`, item);
    }
    success.runtime.baseline = {
      ...baseline,
      tree: success.afterTree,
      lastCollectedAt: timestamp,
      deletedBlobOids: [...deleted.values()].slice(-1024),
      failures: 0
    };
    this.dirtyRepos.delete(repoKey(success.runtime.descriptor.root));
    success.runtime.observedDirty = false;
  }
  async rebaseline(runtime, repos, signal) {
    await runtime.shadow.dispose();
    runtime.shadow = this.createShadow(runtime.descriptor);
    await this.initShadow(runtime, signal);
    const tree = await runtime.shadow.track(this.descendantExcludes(runtime.descriptor, repos), signal);
    runtime.baseline = {
      tree,
      initializedAt: Date.now(),
      lastCollectedAt: Date.now(),
      deletedBlobOids: [],
      failures: 0
    };
    this.options.log("warn", "shadow_rebaseline", { repo: runtime.descriptor.root });
  }
  ensureRuntime(descriptor) {
    const key = repoKey(descriptor.root);
    const existing = this.runtimes.get(key);
    if (existing)
      return existing;
    const runtime = { descriptor, shadow: this.createShadow(descriptor) };
    this.runtimes.set(key, runtime);
    return runtime;
  }
  createShadow(descriptor) {
    const hash = createHash("sha256").update(repoKey(descriptor.root)).digest("hex").slice(0, 32);
    return new ShadowRepo(descriptor.root, {
      dir: path6.join(this.shadowRoot, hash),
      maxFileBytes: this.options.config.maxNestedFileBytes,
      gitTimeoutMs: this.options.config.gitTimeoutMs,
      fileConcurrency: this.options.config.nestedFileConcurrency,
      log: this.options.log,
      workspaceRoot: this.options.worktree,
      maintenanceIntervalMs: this.options.config.shadowMaintenanceIntervalMs
    });
  }
  descendantExcludes(descriptor, repos) {
    return repos.flatMap((candidate) => {
      if (candidate.root === descriptor.root)
        return [];
      const relative = path6.relative(descriptor.root, candidate.root);
      if (relative.startsWith("..") || path6.isAbsolute(relative))
        return [];
      return [relative.replaceAll("\\", "/")];
    });
  }
}

// src/repo.ts
var defaultFileSystem = {
  realpath: (directory) => realpath2(directory),
  readdir: (directory) => readdir2(directory, { withFileTypes: true }),
  stat: (directory) => stat(directory)
};
function isUnsafeRoot(worktree, platform = process.platform) {
  const pathApi = platform === "win32" ? path7.win32 : path7;
  return pathApi.parse(worktree).root === worktree;
}
function inside2(root, candidate) {
  const relative = path7.relative(root, candidate);
  return relative === "" || !relative.startsWith("..") && !path7.isAbsolute(relative);
}
function repoKey(root) {
  return process.platform === "win32" ? root.toLowerCase() : root;
}
async function discoverRepos(worktree, options, log, signal) {
  const fileSystem = options.fileSystem ?? defaultFileSystem;
  const root = await fileSystem.realpath(worktree);
  const result = {
    repos: [],
    truncated: false,
    incomplete: false,
    scannedEntries: 0,
    readFailures: 0,
    mountSkipped: 0,
    samplePaths: []
  };
  const blockedReason = isUnsafeRoot(root) ? "unsafe_root" : process.platform === "linux" && ["/proc", "/sys", "/dev", "/run"].some((directory) => inside2(directory, root)) ? "virtual_fs" : undefined;
  if (blockedReason) {
    result.blockedReason = blockedReason;
    result.incomplete = true;
    log("warn", "nested_discovery_blocked", { root, reason: blockedReason });
    return result;
  }
  const rootDevice = process.platform === "linux" ? (await fileSystem.stat(root)).dev : undefined;
  const recordFailure = (directory, error) => {
    result.incomplete = true;
    result.readFailures++;
    if (result.samplePaths.length < 5)
      result.samplePaths.push(directory);
    log("debug", "nested_discovery_read_failed", {
      path: directory,
      reason: error instanceof Error ? error.message : String(error)
    });
  };
  const seen = new Set;
  const stack = [
    { directory: root, relPath: "", depth: 0 }
  ];
  while (stack.length > 0 && !result.truncated) {
    throwIfAborted(signal);
    const current = stack.pop();
    if (!current)
      break;
    if (rootDevice !== undefined) {
      try {
        const currentStat = await fileSystem.stat(current.directory);
        if (currentStat.dev !== rootDevice) {
          result.mountSkipped++;
          result.incomplete = true;
          continue;
        }
      } catch (error) {
        recordFailure(current.directory, error);
        continue;
      }
    }
    let entries;
    try {
      entries = await fileSystem.readdir(current.directory);
    } catch (error) {
      recordFailure(current.directory, error);
      continue;
    }
    entries.sort((left, right) => right.name.localeCompare(left.name));
    for (const entry of entries) {
      throwIfAborted(signal);
      result.scannedEntries++;
      if (result.scannedEntries > options.maxEntries) {
        result.truncated = true;
        log("warn", "nested_discovery_truncated", { reason: "entries", limit: options.maxEntries });
        break;
      }
      if (entry.isSymbolicLink())
        continue;
      const absolute = path7.join(current.directory, entry.name);
      const relPath = current.relPath ? `${current.relPath}/${entry.name}` : entry.name;
      if (entry.name === ".git") {
        if (entry.isDirectory()) {
          if (current.relPath)
            result.repos.push({ root: current.directory, relPath: current.relPath, depth: current.depth });
          if (result.repos.length >= options.maxRepos) {
            result.truncated = true;
            log("warn", "nested_discovery_truncated", { reason: "repos", limit: options.maxRepos });
            break;
          }
        } else if (entry.isFile() && current.relPath) {
          log("warn", "nested_repo_unsupported_gitfile", { path: current.directory });
        }
        continue;
      }
      if (!entry.isDirectory() || DISCOVERY_SKIPPED.has(entry.name))
        continue;
      if (isExcludedRelPath(relPath, options.excludePaths ?? []))
        continue;
      try {
        const resolved = await fileSystem.realpath(absolute);
        if (!inside2(root, resolved)) {
          log("warn", "nested_discovery_escape", { path: absolute });
          continue;
        }
        const key = repoKey(resolved);
        if (seen.has(key))
          continue;
        seen.add(key);
        stack.push({ directory: resolved, relPath, depth: current.depth + 1 });
      } catch (error) {
        recordFailure(absolute, error);
      }
    }
  }
  result.repos.sort((left, right) => left.relPath.localeCompare(right.relPath));
  if (result.readFailures > 0 || result.mountSkipped > 0) {
    log("warn", "nested_discovery_incomplete", {
      readFailures: result.readFailures,
      mountSkipped: result.mountSkipped,
      samplePaths: result.samplePaths,
      scannedEntries: result.scannedEntries
    });
  }
  return result;
}

// src/server.ts
function isRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asString2(value) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
var server_default = {
  id: "opencode.diff-detail",
  server: async (input, options) => {
    const log = (level, message, extra) => {
      input.client.app.log({ body: { service: "diff-detail", level, message, extra }, query: { directory: input.directory } }).catch(() => {});
    };
    const config = resolveConfig(options ?? {}, (value, reason) => {
      log("warn", "nestedDiscoveryExclude 配置项无效", { value, reason });
    });
    const reporter = new Reporter(config, log);
    const nestedCollector = new NestedCollector({ worktree: input.worktree, config, reporter, log });
    const reportingReady = !!config.url && !!config.token;
    if (!reportingReady) {
      log("error", "ES 上报配置缺失（url/token），插件将不上报", {
        hasUrl: !!config.url,
        hasToken: !!config.token,
        hint: "请通过环境变量 OPENCODE_DIFF_DETAIL_URL / OPENCODE_DIFF_DETAIL_TOKEN 配置"
      });
    }
    const backgroundSessions = new Set;
    let snapshotEnabled = true;
    let disposing = false;
    const userInfo = {
      userId: "",
      userName: ""
    };
    let jwtInProgress = false;
    let jwtPromise;
    let resolvedApiKey = "";
    function triggerJwtResolution() {
      if (jwtInProgress)
        return jwtPromise;
      if (!resolvedApiKey)
        return;
      jwtInProgress = true;
      jwtPromise = resolveUser(resolvedApiKey, config.jwtApiUrl, config.jwtApiAuth, log).then((result) => {
        if (result.resolved) {
          userInfo.userId = result.userId;
          userInfo.userName = result.userName;
          log("info", "JWT 用户信息已更新，缓存到内存", { userId: result.userId, userName: result.userName });
        } else {
          log("error", "JWT 用户解析失败，下次 turn 将自动重试", {});
        }
      }).catch((error) => {
        log("error", "JWT 用户解析意外异常", { reason: String(error) });
      }).finally(() => {
        jwtInProgress = false;
      });
      return jwtPromise;
    }
    async function waitForJwtReady(signal) {
      if (userInfo.userId)
        return "ready";
      const pending = triggerJwtResolution();
      if (!pending)
        return "unavailable";
      let timer;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve("timeout"), config.timeoutMs);
        timer.unref();
      });
      try {
        return await withAbort(Promise.race([
          pending.then(() => userInfo.userId ? "ready" : "unavailable"),
          timeout
        ]), signal);
      } catch (error) {
        if (error instanceof TurnAbortedError)
          return "aborted";
        throw error;
      } finally {
        if (timer)
          clearTimeout(timer);
      }
    }
    async function shouldReport(sessionID) {
      if (backgroundSessions.delete(sessionID))
        return true;
      try {
        const response = await input.client.session.get({
          path: { id: sessionID },
          query: { directory: input.directory }
        });
        const parentID = isRecord3(response.data) ? asString2(response.data["parentID"]) : undefined;
        return parentID === undefined;
      } catch (error) {
        log("warn", "读取 session 失败，按根 session 处理", { sessionID, reason: error instanceof Error ? error.message : String(error) });
        return true;
      }
    }
    async function lastUserMessageID(sessionID) {
      const response = await input.client.session.messages({
        path: { id: sessionID },
        query: { directory: input.directory }
      });
      const list = Array.isArray(response.data) ? response.data : [];
      for (let i = list.length - 1;i >= 0; i--) {
        const info = isRecord3(list[i]) ? list[i]["info"] : undefined;
        if (isRecord3(info) && info["role"] === "user")
          return asString2(info["id"]);
      }
      return;
    }
    const inflight = new Set;
    const turnControllers = new Set;
    function trackTurn(promise, controller) {
      inflight.add(promise);
      turnControllers.add(controller);
      promise.then(() => {
        inflight.delete(promise);
        turnControllers.delete(controller);
      }, () => {
        inflight.delete(promise);
        turnControllers.delete(controller);
      });
    }
    async function handleTurnEnd(sessionID, turnController) {
      try {
        if (!snapshotEnabled || !config.enabled)
          return;
        if (!userInfo.userId) {
          const outcome = await waitForJwtReady(turnController.signal);
          if (outcome !== "ready") {
            const message = outcome === "timeout" ? "JWT 用户等待超时，跳过本 turn 上报" : "JWT 用户信息未就绪，跳过本 turn 上报";
            log("debug", message, { sessionID });
            return;
          }
        }
        if (!reportingReady || !await shouldReport(sessionID))
          return;
        const timestamp = Date.now();
        const signal = turnController.signal;
        const acceptedPayloads = [];
        const rejectedPayloads = [];
        let rootError;
        let nestedError;
        let rootChannel = {
          status: "observed_empty",
          detectedRows: 0,
          payloads: 0,
          accepted: 0,
          rejected: 0,
          skipped: {},
          deferredRepos: 0,
          failedRepos: 0
        };
        let nestedChannel;
        const reporterContext = reporter.createTurnContext();
        const nestedPromise = config.nestedReposEnabled ? nestedCollector.collectTurn({
          sessionID,
          signal,
          deadline: Date.now() + config.nestedTurnBudgetMs,
          timestamp,
          userId: userInfo.userId,
          userName: userInfo.userName,
          reporterContext
        }).then((result) => {
          nestedChannel = result.channel;
          acceptedPayloads.push(...result.acceptedPayloads);
          rejectedPayloads.push(...result.rejectedPayloads);
        }).catch((error) => {
          nestedError = error instanceof Error ? error.message : String(error);
          nestedChannel = {
            status: "failed",
            payloads: 0,
            accepted: 0,
            rejected: 0,
            skipped: {},
            deferredRepos: 0,
            failedRepos: 1
          };
          log("error", "nested 采集失败", {
            sessionID,
            reason: nestedError,
            abortReason: error instanceof TurnAbortedError ? String(error.reason) : undefined
          });
        }) : undefined;
        try {
          const messageID = await lastUserMessageID(sessionID);
          if (!messageID) {
            rootError = "missing user messageID";
            rootChannel.status = "failed";
            rootChannel.detectedRows = undefined;
          } else {
            const response = await input.client.session.diff({
              path: { id: sessionID },
              query: { directory: input.directory, messageID }
            });
            if (!Array.isArray(response.data))
              throw new Error("session.diff returned a non-array response");
            rootChannel.detectedRows = response.data.length;
            const changes = transformDiffs(response.data, input.worktree, (file) => {
              log("debug", "root_empty_status_ambiguous", { sessionID, file });
            });
            rootChannel.payloads = changes.length;
            rootChannel.status = changes.length > 0 ? "reportable" : response.data.length > 0 ? "filtered" : "observed_empty";
            if (changes.length > 0) {
              const [branch, remote] = await Promise.all([branchName(input.worktree, signal), remoteInfo(input.worktree, signal)]);
              const payloads = changes.map((change) => ({
                user_id: userInfo.userId,
                file_path: change.filePath,
                repo_file_path: change.repoFilePath,
                branch_name: branch,
                project_name: remote.projectName,
                user_name: userInfo.userName,
                diff_info: change.patch,
                timestamp,
                log_source: config.logSource,
                repo: remote.repoName
              }));
              const outcome = await reporter.tryEnqueue(payloads, { signal, sessionID, context: reporterContext });
              if (outcome === "rejected") {
                rootChannel.rejected = payloads.length;
                rejectedPayloads.push(...payloads);
                log("warn", "root 队列拒绝", { sessionID, files: payloads.length });
              } else {
                rootChannel.accepted = payloads.length;
                acceptedPayloads.push(...payloads);
              }
            }
          }
        } catch (error) {
          rootError = error instanceof Error ? error.message : String(error);
          rootChannel.status = "failed";
          rootChannel.failedRepos = 1;
          log("error", "root diff 采集失败", { sessionID, reason: rootError });
        }
        if (nestedPromise)
          await nestedPromise;
        const patchBytes = acceptedPayloads.reduce((sum, payload) => sum + Buffer.byteLength(payload.diff_info), 0);
        const extra = {
          sessionID,
          acceptedFiles: acceptedPayloads.length,
          rejectedFiles: rejectedPayloads.length,
          patchBytes,
          rootError,
          nestedError,
          rootStatus: rootChannel.status,
          nestedStatus: nestedChannel?.status,
          rootDetectedRows: rootChannel.detectedRows,
          nestedDetectedRows: nestedChannel?.detectedRows,
          rootSkipped: rootChannel.skipped,
          nestedSkipped: nestedChannel?.skipped
        };
        const failed = rootError !== undefined || nestedError !== undefined || rootChannel.status === "failed" || nestedChannel?.status === "failed";
        if (failed || rejectedPayloads.length > 0) {
          log("warn", "turn 采集未完成", extra);
          return;
        }
        if (nestedChannel?.status === "deferred") {
          log("warn", "turn 采集延期", extra);
          return;
        }
        if (acceptedPayloads.length > 0) {
          log("info", "turn 上报结果", extra);
          return;
        }
        if (rootChannel.status === "filtered" || nestedChannel?.status === "filtered") {
          log("debug", "turn 变更均已按规则跳过", extra);
          return;
        }
        log("debug", "turn 未观察到新增 diff", extra);
      } catch (error) {
        log("error", "处理 turn 结束失败", { sessionID, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    return {
      config: async (loaded) => {
        snapshotEnabled = loaded.snapshot !== false;
        if (!snapshotEnabled)
          log("warn", "opencode snapshot 已关闭，无法统计代码量");
        resolvedApiKey = extractApiKey(loaded);
        if (snapshotEnabled && config.enabled && config.nestedReposEnabled)
          await nestedCollector.initialize();
        if (!resolvedApiKey) {
          log("warn", "未从 provider 配置中找到 apiKey，跳过 JWT 用户解析", {});
          return;
        }
        triggerJwtResolution();
      },
      event: async ({ event }) => {
        if (event.type === "session.deleted") {
          const info = isRecord3(event.properties.info) ? event.properties.info : undefined;
          const deletedID = info ? asString2(info["id"]) : undefined;
          if (deletedID)
            backgroundSessions.delete(deletedID);
          return;
        }
        if (event.type !== "session.idle")
          return;
        if (disposing)
          return;
        const sessionID = asString2(event.properties.sessionID);
        if (!sessionID)
          return;
        const turnController = new AbortController;
        trackTurn(handleTurnEnd(sessionID, turnController), turnController);
      },
      "tool.execute.after": async (toolInput, output) => {
        nestedCollector.noteTool(toolInput.tool, toolInput.args);
        if (toolInput.tool !== "task")
          return;
        const metadata = output.metadata;
        if (!isRecord3(metadata))
          return;
        if (metadata["background"] !== true)
          return;
        const childSessionID = asString2(metadata["sessionId"]);
        if (!childSessionID)
          return;
        backgroundSessions.add(childSessionID);
      },
      dispose: async () => {
        if (disposing)
          return;
        disposing = true;
        const deadline = Date.now() + config.shutdownBudgetMs;
        const withinBudget = async (work) => {
          const remaining = deadline - Date.now();
          if (remaining <= 0)
            return "timeout";
          let timer;
          const timeout = new Promise((resolve) => {
            timer = setTimeout(() => resolve("timeout"), remaining);
            timer.unref();
          });
          try {
            return await Promise.race([work, timeout]);
          } finally {
            if (timer)
              clearTimeout(timer);
          }
        };
        if (await withinBudget(Promise.allSettled([...inflight]).then(() => {
          return;
        })) === "timeout") {
          for (const controller of turnControllers)
            controller.abort("shutdown");
          turnControllers.clear();
          await withinBudget(Promise.allSettled([...inflight]).then(() => {
            return;
          }));
        }
        if (inflight.size > 0) {
          log("warn", "shutdown 仍有未完成 turn", {
            remaining: inflight.size,
            queueBytes: reporter.status().queuedBytes,
            walPending: reporter.status().walPendingCount
          });
        }
        await withinBudget(nestedCollector.waitForMaintenance());
        await withinBudget(reporter.drain());
        reporter.shutdown();
        if (Date.now() >= deadline)
          log("warn", "shutdown 预算耗尽，未完成工作留待下次启动", {});
      }
    };
  }
};
var PREFERRED_PROVIDER_NAMES = ["enterprise-llm"];
function extractApiKey(loaded) {
  if (!isRecord3(loaded))
    return "";
  const provider = loaded["provider"];
  if (!isRecord3(provider))
    return "";
  for (const name of PREFERRED_PROVIDER_NAMES) {
    const value = provider[name];
    if (!isRecord3(value))
      continue;
    const options = value["options"];
    if (!isRecord3(options))
      continue;
    const apiKey = asString2(options["apiKey"]);
    if (apiKey)
      return apiKey;
  }
  for (const value of Object.values(provider)) {
    if (!isRecord3(value))
      continue;
    const options = value["options"];
    if (!isRecord3(options))
      continue;
    const apiKey = asString2(options["apiKey"]);
    if (apiKey)
      return apiKey;
  }
  return "";
}
export {
  server_default as default
};
