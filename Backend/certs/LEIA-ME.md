# Certificados extras (opcional)

Redes com firewall que inspeciona HTTPS (por exemplo, FortiGate) reassinam os certificados dos sites
com a autoridade (CA) da própria rede. Sem essa CA, o backend não consegue falar com o Open Library e a
busca mostra só as obras já cadastradas no Shelf.

A verificação de certificado **não** deve ser desligada. Em vez disso:

1. Peça a CA da rede a quem administra o firewall (arquivo `.crt` ou `.cer` em formato PEM).
2. Confira de quem é antes de confiar nela: só instale uma CA que você saiba de onde veio.
3. Copie o arquivo para esta pasta com a extensão `.crt`.
4. Reconstrua o backend: `docker compose up -d --build backend`.

Os arquivos `.crt` desta pasta ficam fora do Git (veja `.gitignore`): cada ambiente usa a sua.
