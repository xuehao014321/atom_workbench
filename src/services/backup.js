const fs = require('node:fs');
const path = require('node:path');
const sqlite3 = require('sqlite3').verbose();

const ROOT_DIR = path.join(__dirname, '..', '..');
const DEFAULT_DB_PATH = process.env.ATOM_DB_PATH || path.join(ROOT_DIR, 'database.sqlite');
const DEFAULT_USER_DB_DIR = path.join(ROOT_DIR, 'data', 'users');
const DEFAULT_BACKUP_DIR = process.env.ATOM_BACKUP_DIR || path.join(ROOT_DIR, 'backups');
const DEFAULT_RETENTION_DAYS = Math.max(1, Number(process.env.ATOM_BACKUP_RETENTION_DAYS) || 14);
const DEFAULT_TIMEZONE = (process.env.ATOM_TIMEZONE || 'Asia/Shanghai').trim();

function getBackupDateStamp(date = new Date(), timeZone = DEFAULT_TIMEZONE) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date);
}

function vacuumSqliteToFile(sourcePath, destPath) {
    return new Promise((resolve, reject) => {
        if (!sourcePath || sourcePath === ':memory:' || !fs.existsSync(sourcePath)) {
            return resolve({ skipped: true, sourcePath });
        }

        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        const tmpPath = `${destPath}.tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const escapedTmp = tmpPath.replace(/'/g, "''");

        const conn = new sqlite3.Database(sourcePath, sqlite3.OPEN_READONLY, (openErr) => {
            if (openErr) return reject(openErr);
            conn.run(`VACUUM INTO '${escapedTmp}'`, (vacErr) => {
                conn.close(() => {
                    if (vacErr) {
                        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
                        return reject(vacErr);
                    }
                    try {
                        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
                        fs.renameSync(tmpPath, destPath);
                        const stat = fs.statSync(destPath);
                        resolve({
                            skipped: false,
                            sourcePath,
                            destPath,
                            sizeBytes: stat.size
                        });
                    } catch (fsErr) {
                        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
                        reject(fsErr);
                    }
                });
            });
        });
    });
}

function pruneOldBackups(backupDir, retentionDays = DEFAULT_RETENTION_DAYS) {
    if (!fs.existsSync(backupDir)) return [];
    const datedDirs = fs.readdirSync(backupDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name))
        .map(d => d.name)
        .sort()
        .reverse();

    const toPrune = datedDirs.slice(retentionDays);
    const pruned = [];
    for (const dirName of toPrune) {
        const fullPath = path.join(backupDir, dirName);
        fs.rmSync(fullPath, { recursive: true, force: true });
        pruned.push(dirName);
    }
    return pruned;
}

async function runColdBackup(options = {}) {
    const dbPath = options.dbPath || process.env.ATOM_DB_PATH || DEFAULT_DB_PATH;
    const userDbDir = options.userDbDir || DEFAULT_USER_DB_DIR;
    const backupDir = options.backupDir || process.env.ATOM_BACKUP_DIR || DEFAULT_BACKUP_DIR;
    const retentionDays = Math.max(1, Number(options.retentionDays || DEFAULT_RETENTION_DAYS));
    const timeZone = options.timeZone || DEFAULT_TIMEZONE;
    const now = options.now instanceof Date ? options.now : new Date();

    if (!dbPath || dbPath === ':memory:') {
        return { success: true, skipped: true, reason: 'memory_db', files: [], pruned: [] };
    }

    const dateStamp = options.dateStamp || getBackupDateStamp(now, timeZone);
    const snapshotDir = path.join(backupDir, dateStamp);
    fs.mkdirSync(snapshotDir, { recursive: true });

    const files = [];

    // 1. Back up main owner database
    if (fs.existsSync(dbPath)) {
        const mainName = path.basename(dbPath);
        const mainDest = path.join(snapshotDir, mainName);
        const mainRes = await vacuumSqliteToFile(dbPath, mainDest);
        if (!mainRes.skipped) {
            files.push({ name: mainName, sizeBytes: mainRes.sizeBytes });
        }
    }

    // 2. Back up all sub-user tenant databases in data/users/*.sqlite
    if (fs.existsSync(userDbDir)) {
        const userFiles = fs.readdirSync(userDbDir)
            .filter(name => name.endsWith('.sqlite'))
            .sort();
        for (const uFile of userFiles) {
            const src = path.join(userDbDir, uFile);
            const dest = path.join(snapshotDir, 'users', uFile);
            const uRes = await vacuumSqliteToFile(src, dest);
            if (!uRes.skipped) {
                files.push({ name: `users/${uFile}`, sizeBytes: uRes.sizeBytes });
            }
        }
    }

    const manifest = {
        date: dateStamp,
        createdAt: now.toISOString(),
        timeZone,
        retentionDays,
        fileCount: files.length,
        totalBytes: files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0),
        files
    };
    fs.writeFileSync(path.join(snapshotDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8');

    const pruned = pruneOldBackups(backupDir, retentionDays);
    return {
        success: true,
        skipped: false,
        date: dateStamp,
        snapshotDir,
        files,
        totalBytes: manifest.totalBytes,
        pruned
    };
}

function listBackups(options = {}) {
    const backupDir = options.backupDir || process.env.ATOM_BACKUP_DIR || DEFAULT_BACKUP_DIR;
    if (!fs.existsSync(backupDir)) return [];

    return fs.readdirSync(backupDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name))
        .map(d => {
            const manifestPath = path.join(backupDir, d.name, 'manifest.json');
            if (fs.existsSync(manifestPath)) {
                try {
                    return JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
                } catch {}
            }
            return { date: d.name, fileCount: 0, totalBytes: 0, files: [] };
        })
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

module.exports = {
    DEFAULT_RETENTION_DAYS,
    getBackupDateStamp,
    vacuumSqliteToFile,
    pruneOldBackups,
    runColdBackup,
    listBackups
};
