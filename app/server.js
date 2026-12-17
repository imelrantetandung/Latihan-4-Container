const express = require('express');
const path = require('path');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const db = require('./database');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(cookieParser());

app.use(express.static(path.join(__dirname, 'public')));

// Membuat sesi pengguna
app.use('/api', (req, res, next) => {
    let sesi = req.cookies.rakbaca;

    if (!sesi || !/^[a-f0-9]{64}$/.test(sesi)) {
        sesi = crypto.randomBytes(32).toString('hex');

        res.cookie('rakbaca', sesi, {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.COOKIE_SECURE === 'true',
            maxAge: 30 * 24 * 60 * 60 * 1000
        });
    }

    req.sesi = sesi;
    next();
});

// 1. Mengambil seluruh data buku
app.get('/api/buku', (req, res) => {
    const buku = db.prepare(`
        SELECT * FROM katalog
        ORDER BY id
    `).all();

    res.json(buku);
});

// 2. Meminjam buku
app.post('/api/pinjam', (req, res) => {
    const { buku_id, nama_peminjam } = req.body || {};

    if (
        !Number.isInteger(buku_id) ||
        typeof nama_peminjam !== 'string' ||
        nama_peminjam.trim().length < 2 ||
        nama_peminjam.trim().length > 50
    ) {
        return res.status(400).json({
            pesan: 'Data peminjaman tidak valid'
        });
    }

    const hasil = db.prepare(`
        INSERT INTO peminjaman (
            buku_id,
            nama_peminjam,
            sesi
        )
        SELECT k.id, ?, ?
        FROM katalog k
        WHERE k.id = ?
        AND k.tersedia > 0
        AND NOT EXISTS (
            SELECT 1
            FROM peminjaman p
            WHERE p.buku_id = k.id
            AND p.sesi = ?
            AND p.tanggal_kembali IS NULL
        )
    `).run(
        nama_peminjam.trim(),
        req.sesi,
        buku_id,
        req.sesi
    );

    if (hasil.changes === 0) {
        return res.status(409).json({
            pesan: 'Buku tidak tersedia atau sudah kamu pinjam'
        });
    }

    res.status(201).json({
        pesan: 'Buku berhasil dipinjam'
    });
});

// 3. Menampilkan buku yang sedang dipinjam
app.get('/api/peminjaman', (req, res) => {
    const data = db.prepare(`
        SELECT
            p.id,
            b.judul,
            p.nama_peminjam,
            date(
                p.tanggal_pinjam,
                '+7 hours',
                '+7 days'
            ) AS batas
        FROM peminjaman p
        JOIN buku b ON b.id = p.buku_id
        WHERE p.sesi = ?
        AND p.tanggal_kembali IS NULL
        ORDER BY p.id DESC
    `).all(req.sesi);

    res.json(data);
});

// 4. Mengembalikan buku
app.put('/api/kembali/:id', (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id)) {
        return res.status(400).json({
            pesan: 'ID tidak valid'
        });
    }

    const hasil = db.prepare(`
        UPDATE peminjaman
        SET tanggal_kembali = CURRENT_TIMESTAMP
        WHERE id = ?
        AND sesi = ?
        AND tanggal_kembali IS NULL
    `).run(id, req.sesi);

    if (hasil.changes === 0) {
        return res.status(404).json({
            pesan: 'Peminjaman tidak ditemukan'
        });
    }

    res.json({
        pesan: 'Buku berhasil dikembalikan'
    });
});

// 5. Pemeriksaan kesehatan aplikasi
app.get('/health', (req, res) => {
    db.prepare('SELECT 1 FROM buku LIMIT 1').get();

    if (process.env.RELEASE_SHA) res.set('X-RakBaca-Revision', process.env.RELEASE_SHA);
    res.status(200).send('OK');
});

function cekAdmin(req, res, next) {
    const kunci = req.headers['x-admin-key'];

    if (!process.env.ADMIN_KEY ||
        kunci !== process.env.ADMIN_KEY) {

        return res.status(403).json({
            pesan: 'Akses admin ditolak'
        });
    }

    next();
}
// CREATE - Menambahkan buku
app.post('/api/buku', cekAdmin, (req, res) => {

    const { judul, penulis, stok } = req.body || {};

    if (
        typeof judul !== 'string' ||
        typeof penulis !== 'string' ||
        !judul.trim() ||
        !penulis.trim() ||
        !Number.isSafeInteger(stok) ||
        stok < 0
    ) {
        return res.status(400).json({
            pesan: 'Data buku tidak valid'
        });
    }

    const hasil = db.prepare(`
        INSERT INTO buku (judul, penulis, stok)
        VALUES (?, ?, ?)
    `).run(
        judul.trim(),
        penulis.trim(),
        stok
    );

    res.status(201).json({
        pesan: 'Buku berhasil ditambahkan',
        id: hasil.lastInsertRowid
    });
});
if (require.main === module) {
    const server = app.listen(PORT, '0.0.0.0', () => {
        console.log(`Server berjalan di http://localhost:${PORT}`);
    });

    process.once('SIGTERM', () => {
        server.close(() => db.close());
    });
}

module.exports = app;
