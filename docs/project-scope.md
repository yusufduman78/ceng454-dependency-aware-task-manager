# Proje kapsamı

CENG454 Database Applications, 2026–2027 Güz

Bu belge, proje önerisinin teknik kapsamını ve ders geri bildiriminde istenen rol tabanlı erişim kontrolünü özetler.

## Rol tabanlı erişim kontrolü

| İşlem | `regular user` | `admin` |
| --- | --- | --- |
| Proje oluşturma | İzinli | İzinli |
| Görevleri, atamaları ve bağımlılıkları yönetme, proje raporlarını görme | Üyesi olduğu projelerde | Üyesi olduğu projelerde |
| Proje ayarlarını ve üyelikleri yönetme, projeyi silme | Sahibi olduğu projelerde | Sahibi olduğu projelerde |
| Kullanıcıların uygulama rollerini yönetme, yönetici raporlarına erişme | Reddedilir | İzinli |
| Önceden tanımlanmış raporlama görünümlerini ve indeksleri oluşturma veya kaldırma | Reddedilir | İzinli |

Projeyi oluşturan kullanıcı projenin sahibi ve üyesi olur. Görevler yalnızca aynı projenin üyelerine atanabilir. Proje sahipliği ve üyeliği ilgili proje üzerindeki erişimi belirler.

FastAPI, korumalı her istekte kullanıcının rolünü ve işlem için gereken proje üyeliğini veya sahipliğini sunucu tarafında kontrol edecek. Doğrulama senaryoları, normal kullanıcının yönetici işlemlerinden reddedilmesini, üye olmadığı projeye erişimin engellenmesini ve yöneticinin tanımlı raporlama işlemlerini yapabilmesini kapsayacak.

## DQL

Proje ve görevleri listeleme ve filtreleme, görevlerin önkoşullarını ve kendilerine bağlı görevleri sorgulama, bloke ve gecikmiş görevleri bulma, proje ilerlemesi ve ekip iş yükü raporları üretme. Sorgularda JOIN, alt sorgular ve özyinelemeli sorgular kullanılacak.

## DML

Proje, görev, üyelik ve bağımlılık kayıtlarını oluşturma, güncelleme ve silme. Görev durumları, atamalar ve değişiklik geçmişi SQL üzerinden yönetilecek. Bağımlılık ekleme ve güncelleme işlemleri, geçersiz ve döngüsel bağlantıları reddedecek.

## DDL

PostgreSQL şeması ve bütünlük kısıtları elle yazılmış SQL ile tanımlanacak. Yönetici, önceden tanımlanmış raporlama görünümlerini ve indeksleri arayüzden oluşturup kaldırabilecek. Bu işlemler `CREATE VIEW`, `DROP VIEW`, `CREATE INDEX` ve `DROP INDEX` ifadelerini kullanacak.

## Denetim ve arayüz

Seçili SQL işlemleri pgAudit ile kaydedilecek. Görev değişiklik geçmişi uygulamada ayrıca tutulacak. Arayüzde görev panosu, görev detayları ve bağımlılıklar, proje ilerlemesi, gecikme etki raporları ve yönetici raporlama ekranı yer alacak.
