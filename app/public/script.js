let semuaBuku = [];

// Mengambil data buku dari server
async function ambilBuku() {
    const response = await fetch('/api/buku');

    semuaBuku = await response.json();

    cariBuku();
}

// Menampilkan katalog buku
function tampilkanBuku(data) {
    const container = document.getElementById('daftar-buku');

    container.replaceChildren();

    if (data.length === 0) {
        container.textContent = 'Buku tidak ditemukan.';
        return;
    }

    data.forEach(buku => {
        const card = document.createElement('div');

        card.className = 'card';

        card.innerHTML = `
            <div class="cover">📖</div>
            <h3></h3>
            <p></p>
            <div class="stok"></div>
            <button>Pinjam Buku</button>
        `;

        card.querySelector('h3').textContent = buku.judul;

        card.querySelector('p').textContent = buku.penulis;

        card.querySelector('.stok').textContent =
            'Tersedia: ' + buku.tersedia + ' buku';

        const tombol = card.querySelector('button');

        tombol.disabled = buku.tersedia <= 0;

        if (buku.tersedia <= 0) {
            tombol.textContent = 'Stok Habis';
        }

        tombol.onclick = () => pinjamBuku(buku.id);

        container.appendChild(card);
    });
}

// Pencarian buku
function cariBuku() {
    const keyword = document
        .getElementById('search')
        .value
        .toLowerCase();

    const hasil = semuaBuku.filter(buku =>
        buku.judul.toLowerCase().includes(keyword) ||
        buku.penulis.toLowerCase().includes(keyword)
    );

    tampilkanBuku(hasil);
}

document.getElementById('search')
    .addEventListener('input', cariBuku);

// Meminjam buku
async function pinjamBuku(id) {
    const nama = prompt('Masukkan nama peminjam:');

    if (!nama || !nama.trim()) {
        return;
    }

    const response = await fetch('/api/pinjam', {
        method: 'POST',

        headers: {
            'Content-Type': 'application/json'
        },

        body: JSON.stringify({
            buku_id: id,
            nama_peminjam: nama
        })
    });

    const hasil = await response.json();

    alert(hasil.pesan);

    await muatData();
}

// Menampilkan daftar peminjaman
async function ambilPeminjaman() {
    const response = await fetch('/api/peminjaman');

    const data = await response.json();

    const container = document.getElementById(
        'daftar-peminjaman'
    );

    container.replaceChildren();

    if (data.length === 0) {
        container.textContent = 'Belum ada buku yang dipinjam.';
        return;
    }

    data.forEach(item => {
        const div = document.createElement('div');

        div.className = 'pinjam-item';

        div.innerHTML = `
            <div>
                <h3></h3>
                <p class="nama"></p>
                <p class="tanggal"></p>
            </div>

            <button>Kembalikan</button>
        `;

        div.querySelector('h3').textContent = item.judul;

        div.querySelector('.nama').textContent =
            'Peminjam: ' + item.nama_peminjam;

        div.querySelector('.tanggal').textContent =
            'Batas pengembalian: ' + item.batas;

        div.querySelector('button').onclick = () =>
            kembalikanBuku(item.id);

        container.appendChild(div);
    });
}

// Mengembalikan buku
async function kembalikanBuku(id) {
    const konfirmasi = confirm(
        'Apakah kamu yakin ingin mengembalikan buku ini?'
    );

    if (!konfirmasi) {
        return;
    }

    const response = await fetch('/api/kembali/' + id, {
        method: 'PUT'
    });

    const hasil = await response.json();

    alert(hasil.pesan);

    await muatData();
}

// Memuat seluruh data
async function muatData() {
    try {
        await ambilBuku();
        await ambilPeminjaman();
    } catch (error) {
        console.error(error);
        alert('Gagal mengambil data dari server.');
    }
}

muatData();