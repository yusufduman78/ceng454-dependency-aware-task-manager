# Dependency-Aware Project and Task Management System

CENG454 Database Applications dersi için web tabanlı proje ve görev yönetim sistemi. Ekipler proje oluşturabilecek, görev atayabilecek, öncelik ve son tarih belirleyebilecek. Sistem, görevler arasındaki önkoşulları takip edecek, döngüsel bağımlılıkları engelleyecek ve önkoşulları tamamlanmadığı için ilerleyemeyen görevleri gösterecek.

Proje başlangıç aşamasında. Bu depo proje kapsamını ve geliştirme klasörlerini içeriyor.

Uygulamada `admin` ve `regular user` rolleri kullanılacak. Roller ve proje üyeliğine bağlı izinler [proje kapsamında](docs/project-scope.md#rol-tabanlı-erişim-kontrolü) tanımlanıyor.

## Teknolojiler

- Veriler PostgreSQL'de saklanacak. Seçili işlemler pgAudit ile kaydedilecek.
- Backend Python ve FastAPI ile geliştirilecek. Veri erişimi, psycopg ile doğrudan çalıştırılan, elle yazılmış parametreli SQL sorgularıyla sağlanacak.
- Frontend React, JavaScript ve Bootstrap ile geliştirilecek.

## Depo yapısı

| Klasör | İçerik |
| --- | --- |
| [`database/`](database/) | PostgreSQL şeması, SQL sorguları, raporlama görünümleri ve pgAudit yapılandırması |
| [`backend/`](backend/) | FastAPI uç noktaları, psycopg bağlantısı ve işlem yönetimi |
| [`frontend/`](frontend/) | Görev panosu, bağımlılık ekranları, raporlar ve yönetici arayüzü |
| [`research/`](research/) | PostgreSQL, görev bağımlılıkları ve denetim kaydı araştırma notları |
| [`docs/`](docs/) | [Proje kapsamı](docs/project-scope.md), tasarım kararları ve rapor |

## Çalışma planı

- [ ] ER diyagramını ve ilişkisel şemayı tasarla.
- [ ] FastAPI'de rol ve proje üyeliği kontrollerini uygula. Yönetici işlemlerini ve projeler arası erişimi doğrula.
- [ ] Proje, görev, üyelik ve bağımlılık işlemleri için SQL ve API uç noktalarını geliştir.
- [ ] Döngü kontrolü, bloke görevler ve gecikme etki analizi için sorguları geliştir.
- [ ] Görev panosunu, raporları ve yönetici arayüzünü oluştur.
- [ ] Görev değişiklik geçmişini, pgAudit kayıtlarını ve yönetici DDL işlemlerini doğrula.
- [ ] Entegrasyonu tamamla, çalıştırma adımlarını belgele ve ders raporunu hazırla.
