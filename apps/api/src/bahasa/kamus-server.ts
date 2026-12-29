/**
 * Kamus pesan server: kunci = templat bahasa Indonesia persis seperti yang dipakai di kode
 * (`teks('...')`), nilai = terjemahan Inggris dan Mandarin Sederhana dengan placeholder `{variabel}`
 * yang sama. `kamus-server.spec.ts` memastikan setiap entri lengkap dan placeholder-nya cocok, dan
 * setiap `teks('...')` di kode punya entri di sini.
 */
export const KAMUS_SERVER: Record<string, { en: string; zh: string }> = {
  // Umum
  'periksa kembali': { en: 'please check again', zh: '请重新检查' },
  'tidak valid': { en: 'invalid', zh: '无效' },
  'lihat aplikasi': { en: 'see the app', zh: '请查看应用' },

  // Pembayaran paket (verifikasi kasir)
  'Pembayaran Disetujui': { en: 'Payment Approved', zh: '付款已通过' },
  'Bukti Pembayaran Perlu Tindakan': { en: 'Payment Proof Needs Action', zh: '付款凭证需要处理' },
  'Pembayaran Ditolak': { en: 'Payment Rejected', zh: '付款被拒绝' },
  'Pembayaran "{paket}" telah disetujui. Masa aktif paket Anda bertambah {hari} hari.': {
    en: 'Payment for "{paket}" has been approved. Your package validity has been extended by {hari} days.',
    zh: '“{paket}”的付款已通过。您的套餐有效期已延长 {hari} 天。',
  },
  'Pembayaran paket "{paket}" telah disetujui. Paket Anda kini aktif.': {
    en: 'Payment for the "{paket}" package has been approved. Your package is now active.',
    zh: '套餐“{paket}”的付款已通过。您的套餐现已生效。',
  },
  'Bukti transfer paket "{paket}" perlu diunggah ulang ({alasan}{catatan}).': {
    en: 'Please re-upload the transfer proof for the "{paket}" package ({alasan}{catatan}).',
    zh: '请重新上传套餐“{paket}”的转账凭证（{alasan}{catatan}）。',
  },
  'Pembayaran paket "{paket}" ditolak ({alasan}).': {
    en: 'Payment for the "{paket}" package was rejected ({alasan}).',
    zh: '套餐“{paket}”的付款被拒绝（{alasan}）。',
  },
  'Masa aktif paket Anda bertambah {hari} hari.': {
    en: 'Your package validity has been extended by {hari} days.',
    zh: '您的套餐有效期已延长 {hari} 天。',
  },
  'Paket Anda kini aktif dan siap digunakan.': {
    en: 'Your package is now active and ready to use.',
    zh: '您的套餐现已生效，可以使用。',
  },
  'Alasan: {alasan}{catatan}': { en: 'Reason: {alasan}{catatan}', zh: '原因：{alasan}{catatan}' },

  // Email (teks bawaan @dailydose/notification-core untuk email yang benar-benar dikirim)
  'Aktifkan akun Daily Dose Pilates': { en: 'Activate your Daily Dose Pilates account', zh: '激活您的 Daily Dose Pilates 账户' },
  'Akun Daily Dose Pilates Anda siap diaktifkan.': {
    en: 'Your Daily Dose Pilates account is ready to be activated.',
    zh: '您的 Daily Dose Pilates 账户已可激活。',
  },
  'Aktifkan akun': { en: 'Activate account', zh: '激活账户' },
  'Atur password Daily Dose Pilates': { en: 'Set your Daily Dose Pilates password', zh: '设置您的 Daily Dose Pilates 密码' },
  'Anda diundang untuk mengatur password akun Daily Dose Pilates.': {
    en: 'You have been invited to set a password for your Daily Dose Pilates account.',
    zh: '您已受邀为 Daily Dose Pilates 账户设置密码。',
  },
  'Atur password': { en: 'Set password', zh: '设置密码' },
  'Reset password Daily Dose Pilates': { en: 'Reset your Daily Dose Pilates password', zh: '重置您的 Daily Dose Pilates 密码' },
  'Kami menerima permintaan reset password untuk akun Anda.': {
    en: 'We received a request to reset the password for your account.',
    zh: '我们收到了重置您账户密码的请求。',
  },
  'Reset password': { en: 'Reset password', zh: '重置密码' },
  'Pembayaran perlu diperbaiki': { en: 'Your payment needs attention', zh: '付款需要修正' },
  'Bukti pembayaran Anda memerlukan tindakan lebih lanjut.': {
    en: 'Your payment proof requires further action.',
    zh: '您的付款凭证需要进一步处理。',
  },
  'Periksa pesanan': { en: 'Check order', zh: '查看订单' },
  'Pembayaran disetujui dan paket aktif': { en: 'Payment approved and package active', zh: '付款已通过，套餐已生效' },
  'Pembayaran Anda telah disetujui. Paket sudah aktif dan siap digunakan.': {
    en: 'Your payment has been approved. Your package is active and ready to use.',
    zh: '您的付款已通过。套餐已生效，可以使用。',
  },
  'Lihat paket': { en: 'View package', zh: '查看套餐' },
  'Hasil pemeriksaan pembayaran': { en: 'Payment review result', zh: '付款审核结果' },
  'Pembayaran Anda belum dapat disetujui. Buka pesanan untuk melihat hasil pemeriksaan.': {
    en: 'Your payment could not be approved yet. Open the order to see the review result.',
    zh: '您的付款暂未通过。请打开订单查看审核结果。',
  },
  'Lihat pesanan': { en: 'View order', zh: '查看订单' },
  'Pesan otomatis dari Daily Dose Pilates. Jangan membalas email ini.': {
    en: 'Automated message from Daily Dose Pilates. Please do not reply to this email.',
    zh: '此邮件由 Daily Dose Pilates 自动发送，请勿回复。',
  },
  'Tautan berlaku selama 15 menit dan hanya dapat digunakan sekali.': {
    en: 'This link is valid for 15 minutes and can only be used once.',
    zh: '此链接有效期为 15 分钟，且只能使用一次。',
  },

  // Honor instruktur
  " ke rekening {bank} ****{akhiran}": {
    en: " to account {bank} ****{akhiran}",
    zh: "至账户 {bank} ****{akhiran}",
  },
  "Honor mengajar bulan {bulan} sebesar {jumlah} sudah ditransfer{ke} pada {tanggal}.": {
    en: "Your teaching fee for {bulan} of {jumlah} was transferred{ke} on {tanggal}.",
    zh: "您 {bulan} 的授课酬劳 {jumlah} 已于 {tanggal} 转账{ke}。",
  },
  "Honor sudah ditransfer": {
    en: "Teaching fee transferred",
    zh: "授课酬劳已转账",
  },
  "Halo {nama},\n\n{isi}\n\nRincian kelas ada di menu Payroll aplikasi Daily Dose. Terima kasih.": {
    en: "Hi {nama},\n\n{isi}\n\nClass details are in the Payroll menu of the Daily Dose app. Thank you.",
    zh: "{nama}，您好：\n\n{isi}\n\n课程明细请查看 Daily Dose 应用的 Payroll 菜单。谢谢。",
  },

  // Bukti pembayaran
  "Uang masuk terdeteksi": {
    en: "Incoming payment detected",
    zh: "检测到入账",
  },
  "Uang masuk untuk pesanan #{pesanan} sudah tercatat di rekening cabang. Silakan konfirmasi.": {
    en: "Incoming payment for order #{pesanan} has been recorded in the branch account. Please confirm.",
    zh: "订单 #{pesanan} 的款项已记入分店账户。请确认。",
  },
  "Bukti Pembayaran Baru": {
    en: "New Payment Proof",
    zh: "新的付款凭证",
  },
  "Bukti transfer baru diunggah untuk pesanan #{pesanan}. Silakan verifikasi.": {
    en: "A new transfer proof was uploaded for order #{pesanan}. Please verify it.",
    zh: "订单 #{pesanan} 上传了新的转账凭证，请核实。",
  },
  "Bukti Pembayaran Diterima": {
    en: "Payment Proof Received",
    zh: "付款凭证已收到",
  },
  "Bukti transfer Anda telah diterima dan sedang menunggu verifikasi oleh kasir.": {
    en: "Your transfer proof has been received and is awaiting verification by the cashier.",
    zh: "您的转账凭证已收到，正在等待收银员核实。",
  },
  "Unggah Ulang Bukti Bayar": {
    en: "Payment Proof Re-uploaded",
    zh: "付款凭证已重新上传",
  },
  "Bukti transfer revisi telah diunggah untuk pesanan #{pesanan}. Silakan verifikasi ulang.": {
    en: "A revised transfer proof was uploaded for order #{pesanan}. Please verify it again.",
    zh: "订单 #{pesanan} 上传了修改后的转账凭证，请重新核实。",
  },

  // Pemberitahuan Super Owner
  "Pekerjaan otomatis gagal": {
    en: "Automated job failed",
    zh: "自动任务失败",
  },
  "\"{pekerjaan}\" gagal {jumlah} kali berturut-turut (galat {galat}). Cek halaman Kesehatan Sistem dan log server; hubungi pengembang bila berlanjut.": {
    en: "\"{pekerjaan}\" failed {jumlah} times in a row (error {galat}). Check the System Health page and server logs; contact the developer if it continues.",
    zh: "“{pekerjaan}”已连续失败 {jumlah} 次（错误 {galat}）。请查看系统健康页面和服务器日志；如持续出现，请联系开发人员。",
  },
  "Pekerjaan otomatis pulih": {
    en: "Automated job recovered",
    zh: "自动任务已恢复",
  },
  "\"{pekerjaan}\" berjalan normal lagi setelah gagal {jumlah} kali berturut-turut.": {
    en: "\"{pekerjaan}\" is running normally again after failing {jumlah} times in a row.",
    zh: "“{pekerjaan}”在连续失败 {jumlah} 次后已恢复正常运行。",
  },
  "Instruktur": {
    en: "Instructor",
    zh: "教练",
  },
  "Kelas": {
    en: "Class",
    zh: "课程",
  },
  "{kelas} pukul {jam}": {
    en: "{kelas} at {jam}",
    zh: "{jam} 的{kelas}",
  },
  "Instruktur dicatat hadir terlambat": {
    en: "Instructor checked in late",
    zh: "教练迟到签到",
  },
  "{instruktur} dicatat hadir pukul {jam} ({menit} menit setelah mulai) untuk {kelasJam} di {cabang}{pencatat}.": {
    en: "{instruktur} was checked in at {jam} ({menit} minutes after the start) for {kelasJam} at {cabang}{pencatat}.",
    zh: "{instruktur} 于 {jam} 签到（开课后 {menit} 分钟），课程：{kelasJam}，地点：{cabang}{pencatat}。",
  },
  ", dicatat oleh {nama}": {
    en: ", recorded by {nama}",
    zh: "，由 {nama} 记录",
  },
  "Instruktur belum check-in": {
    en: "Instructor has not checked in",
    zh: "教练尚未签到",
  },
  "{instruktur} belum tercatat hadir untuk {kelasJam} di {cabang}, sudah lewat {menit} menit dari jam mulai.": {
    en: "{instruktur} has not checked in for {kelasJam} at {cabang}; it is already {menit} minutes past the start time.",
    zh: "{instruktur} 尚未签到，课程：{kelasJam}，地点：{cabang}，已超过开课时间 {menit} 分钟。",
  },

  // Pengingat WhatsApp terjadwal (reminder-schedule)
  "Halo {nama},\n\nPengingat ramah: Masa berlaku *{paket}* Anda tersisa *7 hari lagi* (*{berlaku_sampai}*) dengan sisa *{sisa_sesi} sesi*.\n\nPesan jadwal kelas Pilates Anda sekarang agar sesi tidak kedaluwarsa.\n\n_Daily Dose Pilates_": {
    en: "Hi {nama},\n\nFriendly reminder: your *{paket}* is valid for *7 more days* (*{berlaku_sampai}*) with *{sisa_sesi} sessions* left.\n\nBook your Pilates classes now so your sessions don't expire.\n\n_Daily Dose Pilates_",
    zh: "{nama}，您好：\n\n温馨提醒：您的 *{paket}* 有效期还剩 *7 天*（*{berlaku_sampai}*），剩余 *{sisa_sesi} 节课*。\n\n请尽快预约普拉提课程，以免课次过期。\n\n_Daily Dose Pilates_",
  },
  "Halo {nama},\n\nMasa berlaku *{paket}* Anda tersisa *3 hari lagi* (*{berlaku_sampai}*) dengan sisa *{sisa_sesi} sesi*.\n\nYuk manfaatkan sisa sesi Anda untuk berolahraga bersama instruktur Daily Dose Pilates.\n\n_Daily Dose Pilates_": {
    en: "Hi {nama},\n\nYour *{paket}* is valid for *3 more days* (*{berlaku_sampai}*) with *{sisa_sesi} sessions* left.\n\nMake the most of your remaining sessions and train with the Daily Dose Pilates instructors.\n\n_Daily Dose Pilates_",
    zh: "{nama}，您好：\n\n您的 *{paket}* 有效期还剩 *3 天*（*{berlaku_sampai}*），剩余 *{sisa_sesi} 节课*。\n\n快来用完剩余课次，和 Daily Dose Pilates 的教练一起锻炼吧。\n\n_Daily Dose Pilates_",
  },
  "Halo {nama},\n\nMasa berlaku *{paket}* Anda akan berakhir *BESOK* (*{berlaku_sampai}*) dengan sisa *{sisa_sesi} sesi*.\n\nJangan sampai sesi Anda hangus! Segera reservasi jadwal kelas Pilates favorit Anda hari ini.\n\n_Daily Dose Pilates_": {
    en: "Hi {nama},\n\nYour *{paket}* expires *TOMORROW* (*{berlaku_sampai}*) with *{sisa_sesi} sessions* left.\n\nDon't let your sessions go to waste! Book your favourite Pilates class today.\n\n_Daily Dose Pilates_",
    zh: "{nama}，您好：\n\n您的 *{paket}* 将于*明天*到期（*{berlaku_sampai}*），剩余 *{sisa_sesi} 节课*。\n\n别让课次白白作废！今天就预约您喜欢的普拉提课程吧。\n\n_Daily Dose Pilates_",
  },
  "Halo {nama},\n\nPaket Pilates Anda di Daily Dose telah berakhir. Tetap jaga kebugaran dan rutinitas sehat Anda!\n\nDapatkan penawaran paket terbaru kami melalui tautan berikut:\n{tautan_paket}\n\nAtau balas pesan ini untuk terhubung langsung dengan tim kami.\n_Daily Dose Pilates_": {
    en: "Hi {nama},\n\nYour Pilates package at Daily Dose has ended. Keep up your fitness and healthy routine!\n\nSee our latest package offers here:\n{tautan_paket}\n\nOr reply to this message to talk to our team directly.\n_Daily Dose Pilates_",
    zh: "{nama}，您好：\n\n您在 Daily Dose 的普拉提套餐已到期。请继续保持健康和运动习惯！\n\n通过以下链接查看我们最新的套餐优惠：\n{tautan_paket}\n\n或直接回复此消息，与我们的团队联系。\n_Daily Dose Pilates_",
  },
  "Member": {
    en: "Member",
    zh: "会员",
  },
  "Paket Pilates": {
    en: "Pilates package",
    zh: "普拉提套餐",
  },
  "Customer": {
    en: "Customer",
    zh: "客户",
  },
  "*[DIGEST ADMIN 3 JAM - {cabang}]*": {
    en: "*[3-HOUR ADMIN DIGEST - {cabang}]*",
    zh: "*[管理员 3 小时摘要 - {cabang}]*",
  },
  "Waktu: {waktu}": {
    en: "Time: {waktu}",
    zh: "时间：{waktu}",
  },
  "Daftar Customer Paket Hampir Habis / Expired:": {
    en: "Customers with packages running out / expired:",
    zh: "套餐即将用完 / 已过期的客户：",
  },
  "{no}. *{nama}* ({telepon}) | Sisa: *{sisa} Sesi* | Exp: {exp}": {
    en: "{no}. *{nama}* ({telepon}) | Left: *{sisa} Sessions* | Exp: {exp}",
    zh: "{no}. *{nama}*（{telepon}）| 剩余：*{sisa} 节* | 到期：{exp}",
  },
  "{no}. {nama}, menunggu {hari} hari": {
    en: "{no}. {nama}, waiting {hari} days",
    zh: "{no}. {nama}，已等待 {hari} 天",
  },
  "dan {jumlah} lainnya": {
    en: "and {jumlah} more",
    zh: "以及另外 {jumlah} 项",
  },
  "*Pengajuan batal < 12 jam menunggu keputusan: {jumlah}*": {
    en: "*Cancellation requests < 12 hours awaiting decision: {jumlah}*",
    zh: "*开课前 12 小时内的取消申请待处理：{jumlah}*",
  },
  "Putuskan di menu Perlu tindakan. Sesi member tertahan sampai diputuskan.": {
    en: "Decide in the Action needed menu. The member's session is on hold until decided.",
    zh: "请在“待处理”菜单中作出决定。决定之前，会员的课次将被保留。",
  },
  "*[REKAP 3 HARI OWNER - {cabang}]*\nTanggal: {tanggal}\n\n• Paket Member Aktif: *{aktif} paket*\n• Paket Kedaluwarsa: *{kedaluwarsa} paket*\n\nLaporan performa finansial cabang tersedia di dashboard Daily Dose.": {
    en: "*[3-DAY OWNER RECAP - {cabang}]*\nDate: {tanggal}\n\n• Active member packages: *{aktif} packages*\n• Expired packages: *{kedaluwarsa} packages*\n\nThe branch financial performance report is available on the Daily Dose dashboard.",
    zh: "*[负责人 3 天汇总 - {cabang}]*\n日期：{tanggal}\n\n• 有效会员套餐：*{aktif} 个*\n• 已过期套餐：*{kedaluwarsa} 个*\n\n分店财务表现报告请查看 Daily Dose 仪表板。",
  },

  // QR kehadiran
  "Halo {nama}, ini QR kehadiran mengajar Daily Dose Anda. Simpan gambar ini dan tunjukkan ke staf di meja check-in setiap tiba di studio; presensi dan honor tercatat dari sini. Jangan bagikan ke orang lain.": {
    en: "Hi {nama}, this is your Daily Dose teaching attendance QR. Save this image and show it to the staff at the check-in desk every time you arrive at the studio; your attendance and fee are recorded from it. Do not share it with anyone.",
    zh: "{nama}，您好，这是您的 Daily Dose 授课签到二维码。请保存此图片，每次到达工作室时出示给签到台的工作人员；出勤和酬劳均据此记录。请勿分享给他人。",
  },
  "Halo {nama}, ini QR kehadiran Daily Dose Anda. Simpan gambar ini dan tunjukkan ke staf di meja check-in setiap datang ke kelas. QR ini sama untuk semua kelas Anda; jangan bagikan ke orang lain.": {
    en: "Hi {nama}, this is your Daily Dose attendance QR. Save this image and show it to the staff at the check-in desk every time you come to class. This QR is the same for all your classes; do not share it with anyone.",
    zh: "{nama}，您好，这是您的 Daily Dose 签到二维码。请保存此图片，每次来上课时出示给签到台的工作人员。此二维码适用于您的所有课程；请勿分享给他人。",
  },

  // Pesan otomatis member
  "Halo Kak {nama}\n\nAkun Daily Dose Pilates Kakak sudah terdaftar.\n\nMohon dibaca Syarat & Ketentuan paket di sini:\n{tautan}\n\nDengan membalas \"Saya setuju\", membeli paket, atau mengikuti sesi setelah WhatsApp ini, Kakak dianggap telah menyetujui Syarat & Ketentuan tersebut 🙏\n\nTerima kasih!": {
    en: "Hi {nama}\n\nYour Daily Dose Pilates account has been registered.\n\nPlease read the package Terms & Conditions here:\n{tautan}\n\nBy replying \"I agree\", buying a package, or attending a session after this WhatsApp, you are deemed to have accepted these Terms & Conditions 🙏\n\nThank you!",
    zh: "{nama}，您好\n\n您的 Daily Dose Pilates 账户已注册成功。\n\n请在此阅读套餐条款与条件：\n{tautan}\n\n回复“我同意”、购买套餐或在收到此 WhatsApp 后参加课程，即视为您已同意上述条款与条件 🙏\n\n谢谢！",
  },
  "Halo Kak {nama}\n\nTerima kasih sudah membeli paket {paket} di Daily Dose Pilates {cabang}.\n\nDengan membeli paket ini dan mengikuti sesi di Daily Dose Pilates, Kakak telah menyetujui Syarat & Ketentuan berikut:\n{tautan}\n\nTerima kasih!": {
    en: "Hi {nama}\n\nThank you for buying the {paket} package at Daily Dose Pilates {cabang}.\n\nBy buying this package and attending sessions at Daily Dose Pilates, you have accepted the following Terms & Conditions:\n{tautan}\n\nThank you!",
    zh: "{nama}，您好\n\n感谢您在 Daily Dose Pilates {cabang} 购买 {paket} 套餐。\n\n购买此套餐并在 Daily Dose Pilates 上课，即表示您已同意以下条款与条件：\n{tautan}\n\n谢谢！",
  },
  "Halo Kak {nama}\n\nKami mengingatkan jadwal latihan Kakak besok:\n{kelas}{instruktur}\n{tanggal}, pukul {jam}\nDaily Dose Pilates {cabang}\n\nPembatalan atau perubahan jadwal paling lambat 12 jam sebelum kelas. Sampai jumpa di studio!": {
    en: "Hi {nama}\n\nA reminder of your class tomorrow:\n{kelas}{instruktur}\n{tanggal}, at {jam}\nDaily Dose Pilates {cabang}\n\nCancellations or schedule changes must be made at least 12 hours before class. See you at the studio!",
    zh: "{nama}，您好\n\n提醒您明天的课程：\n{kelas}{instruktur}\n{tanggal} {jam}\nDaily Dose Pilates {cabang}\n\n取消或更改时间须在开课前至少 12 小时办理。工作室见！",
  },
  " bersama {nama}": {
    en: " with {nama}",
    zh: "（{nama}）",
  },

  // Kelas: penugasan instruktur dan pembatalan oleh studio
  "Penugasan Mengajar Baru": {
    en: "New Teaching Assignment",
    zh: "新的授课安排",
  },
  "Anda dijadwalkan mengajar kelas \"{kelas}\" di {cabang} pada {waktu}.": {
    en: "You are scheduled to teach \"{kelas}\" at {cabang} on {waktu}.",
    zh: "您已被安排于 {waktu} 在 {cabang} 教授课程“{kelas}”。",
  },
  "Studio tidak dapat digunakan / pemeliharaan": {
    en: "Studio unavailable / maintenance",
    zh: "工作室无法使用 / 维护中",
  },
  "Instruktur berhalangan hadir": {
    en: "Instructor unable to attend",
    zh: "教练无法出席",
  },
  "Kendala teknis / keselamatan": {
    en: "Technical / safety issue",
    zh: "技术 / 安全问题",
  },
  "Alasan operasional studio": {
    en: "Studio operational reasons",
    zh: "工作室运营原因",
  },
  "{alasan} ({catatan})": {
    en: "{alasan} ({catatan})",
    zh: "{alasan}（{catatan}）",
  },
  "Halo {nama},\n\nKami menginformasikan bahwa kelas Pilates *{kelas}* di cabang *{cabang}* pada *{waktu}* dibatalkan oleh pihak studio ({alasan}).\n\nKuota sesi Anda tetap aman dan dapat langsung Anda gunakan kembali untuk memilih jadwal kelas lainnya.\n\nMohon maaf atas ketidaknyamanan ini.\n_Daily Dose Pilates_": {
    en: "Hi {nama},\n\nWe would like to let you know that the Pilates class *{kelas}* at *{cabang}* on *{waktu}* has been cancelled by the studio ({alasan}).\n\nYour session credit is safe and you can use it right away to book another class.\n\nWe apologise for the inconvenience.\n_Daily Dose Pilates_",
    zh: "{nama}，您好：\n\n特此通知，您在 *{cabang}* 于 *{waktu}* 的普拉提课程 *{kelas}* 已被工作室取消（{alasan}）。\n\n您的课次不受影响，可立即用于预约其他课程。\n\n给您带来不便，敬请谅解。\n_Daily Dose Pilates_",
  },
  "Halo Coach {nama},\n\nKelas *{kelas}* di cabang *{cabang}* pada *{waktu}* telah dibatalkan oleh pihak studio ({alasan}).\n\nJadwal mengajar Anda telah dibebaskan. Terima kasih.\n_Daily Dose Pilates_": {
    en: "Hi Coach {nama},\n\nThe class *{kelas}* at *{cabang}* on *{waktu}* has been cancelled by the studio ({alasan}).\n\nYour teaching slot has been released. Thank you.\n_Daily Dose Pilates_",
    zh: "{nama} 教练，您好：\n\n*{cabang}* 于 *{waktu}* 的课程 *{kelas}* 已被工作室取消（{alasan}）。\n\n您的授课时段已释放。谢谢。\n_Daily Dose Pilates_",
  },

  // Kelas: batal otomatis karena kuota minimum
  "Halo {nama},\n\nKami informasikan bahwa kelas Pilates *{kelas}* di cabang *{cabang}* pada *{waktu}* dibatalkan otomatis karena kuota minimum kelas ({minimum} orang) belum terpenuhi.\n\nKuota sesi Anda tetap aman dan dapat langsung digunakan untuk memilih jadwal kelas lainnya.\n\nTerima kasih atas pengertian Anda.\n_Daily Dose Pilates_": {
    en: "Hi {nama},\n\nWe would like to let you know that the Pilates class *{kelas}* at *{cabang}* on *{waktu}* was cancelled automatically because the class minimum ({minimum} people) was not reached.\n\nYour session credit is safe and can be used right away to book another class.\n\nThank you for your understanding.\n_Daily Dose Pilates_",
    zh: "{nama}，您好：\n\n特此通知，您在 *{cabang}* 于 *{waktu}* 的普拉提课程 *{kelas}* 因未达到最低开课人数（{minimum} 人）已自动取消。\n\n您的课次不受影响，可立即用于预约其他课程。\n\n感谢您的理解。\n_Daily Dose Pilates_",
  },
  "Halo Coach {nama},\n\nKelas *{kelas}* di cabang *{cabang}* pada *{waktu}* dibatalkan otomatis oleh sistem karena kuota minimum ({minimum} peserta) tidak terpenuhi.\n\nJadwal mengajar Anda telah dibebaskan. Terima kasih.\n_Daily Dose Pilates_": {
    en: "Hi Coach {nama},\n\nThe class *{kelas}* at *{cabang}* on *{waktu}* was cancelled automatically by the system because the minimum ({minimum} participants) was not reached.\n\nYour teaching slot has been released. Thank you.\n_Daily Dose Pilates_",
    zh: "{nama} 教练，您好：\n\n*{cabang}* 于 *{waktu}* 的课程 *{kelas}* 因未达到最低人数（{minimum} 名学员）已被系统自动取消。\n\n您的授课时段已释放。谢谢。\n_Daily Dose Pilates_",
  },
  "[NOTIFIKASI OPERASIONAL DD]\nKelas *{kelas}* di cabang *{cabang}* pada *{waktu}* telah DIBATALKAN OTOMATIS (Peserta: {peserta}/{minimum}).\n\nSeluruh peserta telah diinfokan melalui WhatsApp.": {
    en: "[DD OPERATIONS NOTICE]\nThe class *{kelas}* at *{cabang}* on *{waktu}* was CANCELLED AUTOMATICALLY (Participants: {peserta}/{minimum}).\n\nAll participants have been informed via WhatsApp.",
    zh: "[DD 运营通知]\n*{cabang}* 于 *{waktu}* 的课程 *{kelas}* 已被自动取消（学员：{peserta}/{minimum}）。\n\n所有学员均已通过 WhatsApp 收到通知。",
  },

  // Pembatalan terlambat
  "Pengajuan pembatalan menunggu keputusan": {
    en: "Cancellation request awaiting decision",
    zh: "取消申请待决定",
  },
  "{nama} mengajukan pembatalan kurang dari 12 jam sebelum kelas (booking #{nomor}).": {
    en: "{nama} requested a cancellation less than 12 hours before class (booking #{nomor}).",
    zh: "{nama} 在开课前不到 12 小时申请取消（预约 #{nomor}）。",
  },
  "Pembatalan Terlambat Disetujui": {
    en: "Late Cancellation Approved",
    zh: "逾时取消已批准",
  },
  "Pembatalan Terlambat Ditolak": {
    en: "Late Cancellation Rejected",
    zh: "逾时取消被拒绝",
  },
  "Permohonan pembatalan terlambat Anda telah disetujui. Sesi kelas Anda telah dikembalikan.": {
    en: "Your late cancellation request has been approved. Your class session has been returned.",
    zh: "您的逾时取消申请已批准，课次已退回。",
  },
  "Permohonan pembatalan terlambat Anda ditolak ({catatan})": {
    en: "Your late cancellation request was rejected ({catatan})",
    zh: "您的逾时取消申请被拒绝（{catatan}）",
  },
  "Permohonan pembatalan terlambat Anda ditolak.": {
    en: "Your late cancellation request was rejected.",
    zh: "您的逾时取消申请被拒绝。",
  },

  // Booking kelas
  "Booking Dibatalkan": {
    en: "Booking Cancelled",
    zh: "预约已取消",
  },
  "Booking kelas \"{kelas}\" di {cabang} berhasil dibatalkan. Kuota sesi Anda tetap aman.": {
    en: "Your booking for \"{kelas}\" at {cabang} has been cancelled. Your session credit is safe.",
    zh: "您在 {cabang} 的课程“{kelas}”预约已成功取消。您的课次不受影响。",
  },
  "{nama} membatalkan booking kelas \"{kelas}\". Kursi kembali tersedia.": {
    en: "{nama} cancelled their booking for \"{kelas}\". The spot is available again.",
    zh: "{nama} 取消了课程“{kelas}”的预约。名额已重新开放。",
  },
  "Booking Berhasil": {
    en: "Booking Confirmed",
    zh: "预约成功",
  },
  "Kelas \"{kelas}\" di {cabang} pada {waktu} berhasil dipesan.": {
    en: "\"{kelas}\" at {cabang} on {waktu} has been booked.",
    zh: "已成功预约 {waktu} 在 {cabang} 的课程“{kelas}”。",
  },
  "Pemesanan Kelas Baru": {
    en: "New Class Booking",
    zh: "新的课程预约",
  },
  "{nama} memesan kelas \"{kelas}\" ({waktu}).": {
    en: "{nama} booked \"{kelas}\" ({waktu}).",
    zh: "{nama} 预约了课程“{kelas}”（{waktu}）。",
  },

  // Pindah jadwal (reschedule)
  "Jadwal sudah dipindah": {
    en: "Schedule changed",
    zh: "时间已更改",
  },
  "Booking Anda pindah ke \"{kelas}\" pada {waktu}. Sesi paket tidak berubah.": {
    en: "Your booking has moved to \"{kelas}\" on {waktu}. Your package sessions are unchanged.",
    zh: "您的预约已改至 {waktu} 的“{kelas}”。套餐课次不变。",
  },
  " pada {waktu}": {
    en: " on {waktu}",
    zh: "（{waktu}）",
  },
  "Reschedule Disetujui": {
    en: "Reschedule Approved",
    zh: "改期已批准",
  },
  "Permohonan pindah ke kelas \"{kelas}\"{waktu} telah disetujui. Sampai jumpa di kelas!": {
    en: "Your request to move to \"{kelas}\"{waktu} has been approved. See you in class!",
    zh: "您改至课程“{kelas}”{waktu}的申请已批准。课堂上见！",
  },
  "target kelas tidak tersedia atau penuh": {
    en: "the target class is unavailable or full",
    zh: "目标课程不可用或已满",
  },
  "di luar kebijakan reschedule": {
    en: "it is outside the reschedule policy",
    zh: "不符合改期政策",
  },
  "di luar cakupan cabang": {
    en: "it is outside the branch scope",
    zh: "超出分店范围",
  },
  "Reschedule Belum Disetujui": {
    en: "Reschedule Not Approved",
    zh: "改期未获批准",
  },
  "Permohonan reschedule Anda belum dapat disetujui{alasan}. Booking tetap berada pada kelas semula.": {
    en: "Your reschedule request could not be approved{alasan}. Your booking stays in the original class.",
    zh: "您的改期申请未能获批{alasan}。预约仍保留在原课程。",
  },
  " karena {alasan}": {
    en: " because {alasan}",
    zh: "，原因：{alasan}",
  },

  // Sosial member
  "Ajakan berteman": {
    en: "Friend request",
    zh: "好友邀请",
  },
  "{nama} mengajak Anda berteman setelah kelas {kelas}.": {
    en: "{nama} sent you a friend request after the {kelas} class.",
    zh: "{nama} 在 {kelas} 课后向您发送了好友邀请。",
  },
  "Ajakan diterima": {
    en: "Friend request accepted",
    zh: "好友邀请已接受",
  },
  "{nama} menerima ajakan berteman Anda. Sekarang Anda bisa saling kirim pesan.": {
    en: "{nama} accepted your friend request. You can now message each other.",
    zh: "{nama} 接受了您的好友邀请。现在你们可以互相发消息了。",
  },
  "{pelapor} melaporkan {dilapor}: {alasan}": {
    en: "{pelapor} reported {dilapor}: {alasan}",
    zh: "{pelapor} 举报了 {dilapor}：{alasan}",
  },
  "member": {
    en: "member",
    zh: "会员",
  },
  "Laporan member baru": {
    en: "New member report",
    zh: "新的会员举报",
  },
  // Pengajuan pembatalan kelas
  'Pembatalan kelas menunggu persetujuan': { en: 'Class cancellation awaiting approval', zh: '课程取消待审批' },
  'Kelas {kelas} di {cabang} pada {waktu} ({peserta} peserta) diajukan untuk dibatalkan.': {
    en: 'Cancellation requested for {kelas} at {cabang} on {waktu} ({peserta} participants).',
    zh: '已申请取消 {cabang} 于 {waktu} 的 {kelas} 课程（{peserta} 名学员）。',
  },
  'Pembatalan kelas disetujui': { en: 'Class cancellation approved', zh: '课程取消已批准' },
  'Pembatalan kelas ditolak': { en: 'Class cancellation rejected', zh: '课程取消被拒绝' },
  'Kelas {kelas} pada {waktu} sudah dibatalkan dan peserta dikabari.': {
    en: '{kelas} on {waktu} has been cancelled and participants have been notified.',
    zh: '{waktu} 的 {kelas} 课程已取消，并已通知学员。',
  },
  'Kelas {kelas} pada {waktu} tetap berjalan. Catatan: {catatan}': {
    en: '{kelas} on {waktu} will go ahead. Note: {catatan}',
    zh: '{waktu} 的 {kelas} 课程照常进行。备注：{catatan}',
  },
};
