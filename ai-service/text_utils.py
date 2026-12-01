"""Metin ön işleme yardımcıları.

Bu fonksiyon ayrı bir modülde tutulur; çünkü eğitilmiş model (pickle) içinde
referans olarak saklanır ve hem train_model.py hem app.py tarafından aynı adla
bulunabilmesi gerekir.
"""


def tr_lower(text):
    """Türkçeye uygun küçük harfe çevirme.

    Python'un str.lower() fonksiyonu "İ" harfini "i̇" (i + birleşik nokta),
    "I" harfini de "ı" yerine "i" yapar. Bu yüzden "MİGROS" ile "Migros"
    farklı kelimeler gibi görünür. Önce bu iki harf elle dönüştürülür.
    """
    return str(text).replace("I", "ı").replace("İ", "i").lower()
