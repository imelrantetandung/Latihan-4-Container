const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');

fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(
    path.join(dataDir, 'perpustakaan.db')
);

db.exec('PRAGMA foreign_keys = ON');

console.log('Database berhasil terhubung');



db.exec(`
    CREATE TABLE IF NOT EXISTS buku (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        judul TEXT NOT NULL,
        penulis TEXT NOT NULL,
        stok INTEGER NOT NULL CHECK (stok >= 0)
    );
`);

db.exec(`
    CREATE TABLE IF NOT EXISTS peminjaman (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        buku_id INTEGER NOT NULL,
        nama_peminjam TEXT NOT NULL,
        tanggal_pinjam TEXT DEFAULT CURRENT_TIMESTAMP,
        tanggal_kembali TEXT,
        FOREIGN KEY (buku_id) REFERENCES buku(id)
    );
`);


const versi = db.prepare(
    'PRAGMA user_version'
).get().user_version;

if (versi === 0) {
    db.exec(`
        INSERT INTO buku (id, judul, penulis, stok)
        VALUES
        (1, 'Laskar Pelangi', 'Andrea Hirata', 5),
        (2, 'Bumi', 'Tere Liye', 3),
        (3, 'Laut Bercerita', 'Leila S. Chudori', 4),
        (4, 'Negeri 5 Menara', 'Ahmad Fuadi', 2),
        (5, 'Perahu Kertas', 'Dee Lestari', 3),
        (6, 'Hujan', 'Tere Liye', 5)
        ON CONFLICT(id) DO NOTHING;

        PRAGMA user_version = 1;
    `);
}

const kolom = db.prepare(
    'PRAGMA table_info(peminjaman)'
).all();

if (!kolom.some(k => k.name === 'sesi')) {
    db.exec(`
        ALTER TABLE peminjaman
        ADD COLUMN sesi TEXT
    `);
}

db.exec(`
    PRAGMA busy_timeout = 5000;

    CREATE VIEW IF NOT EXISTS katalog AS
    SELECT
        b.*,
        b.stok - (
            SELECT COUNT(*)
            FROM peminjaman p
            WHERE p.buku_id = b.id
            AND p.tanggal_kembali IS NULL
        ) AS tersedia
    FROM buku b;
`);
module.exports = db;