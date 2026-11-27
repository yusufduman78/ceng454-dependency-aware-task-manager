# Proje kapsamı

CENG454 Database Applications, 2026–2027 Güz

Bu belge, ders için hazırlanan proje önerisinin teknik kapsamını özetler.

## DQL

Proje ve görevleri listeleme ve filtreleme, görevlerin önkoşullarını ve kendilerine bağlı görevleri sorgulama, bloke ve gecikmiş görevleri bulma, proje ilerlemesi ve ekip iş yükü raporları üretme. Sorgularda JOIN, alt sorgular ve özyinelemeli sorgular kullanılacak.

## DML

Proje, görev, üyelik ve bağımlılık kayıtlarını oluşturma, güncelleme ve silme. Görev durumları, atamalar ve değişiklik geçmişi SQL üzerinden yönetilecek. Bağımlılık ekleme ve güncelleme işlemleri, geçersiz ve döngüsel bağlantıları reddedecek.

## DDL

PostgreSQL şeması ve bütünlük kısıtları elle yazılmış SQL ile tanımlanacak. Yönetici, önceden tanımlanmış raporlama görünümlerini ve indeksleri arayüzden oluşturup kaldırabilecek. Bu işlemler `CREATE VIEW`, `DROP VIEW`, `CREATE INDEX` ve `DROP INDEX` ifadelerini kullanacak.

## Denetim ve arayüz

Seçili SQL işlemleri pgAudit ile kaydedilecek. Görev değişiklik geçmişi uygulamada ayrıca tutulacak. Arayüzde görev panosu, görev detayları ve bağımlılıklar, proje ilerlemesi, gecikme etki raporları ve yönetici raporlama ekranı yer alacak.
