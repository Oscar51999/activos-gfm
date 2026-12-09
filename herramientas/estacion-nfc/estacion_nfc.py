"""
Estación NFC · Sistema de activos Grupo Firme (Departamento de TICS)

Usa el lector/grabador USB (tipo ACR122U) con el ERP en el navegador:
  • LEER: al acercar un sticker, escribe su número de serie en el campo donde esté el cursor
    y da Enter (sirve en Escanear, Etiquetas NFC e Inventario físico).
  • GRABAR: si copiaste el enlace de un activo en el ERP (Etiquetas NFC → "1 · Enlace" → Copiar),
    el siguiente sticker que acerques se graba con ese enlace y además se liga (escribe su número + Enter).
    Así cualquier celular que lo toque abre la ficha del activo.
    (el número se manda con "#G" al final para que el ERP lo marque como grabado).
Cada enlace copiado se graba una sola vez: el siguiente sticker solo se lee, hasta que copies otro enlace.

Ejecutar:  python estacion_nfc.py          (leer y grabar)
           python estacion_nfc.py --leer   (solo leer)
"""
import sys
import time

try:
    from smartcard.System import readers
    from smartcard.Exceptions import NoCardException, CardConnectionException
    import pyperclip
    from pynput.keyboard import Controller, Key
except ImportError:
    print('Faltan componentes. Ejecuta primero "instalar.bat".')
    input('Enter para salir…')
    sys.exit(1)

SOLO_LEER = '--leer' in sys.argv
DOMINIO = 'activos.gfmexico.mx/#/q/'
teclado = Controller()


def apdu(con, cmd):
    data, sw1, sw2 = con.transmit(cmd)
    if (sw1, sw2) != (0x90, 0x00):
        raise IOError(f'El lector respondió {sw1:02X}{sw2:02X}')
    return data


def uid_de(con) -> str:
    return ''.join(f'{b:02X}' for b in apdu(con, [0xFF, 0xCA, 0x00, 0x00, 0x00]))


def leer_paginas(con, pagina: int) -> list:
    return apdu(con, [0xFF, 0xB0, 0x00, pagina, 0x10])  # 4 páginas (16 bytes)


def escribir_pagina(con, pagina: int, cuatro: list):
    apdu(con, [0xFF, 0xD6, 0x00, pagina, 0x04] + cuatro)


def ndef_url(url: str) -> list:
    """Mensaje NDEF con un registro URI, dentro de su TLV."""
    prefijo, resto = 0x00, url
    for codigo, p in ((0x04, 'https://'), (0x03, 'http://')):
        if url.startswith(p):
            prefijo, resto = codigo, url[len(p):]
            break
    carga = [prefijo] + list(resto.encode('utf-8'))
    if len(carga) > 255:
        raise ValueError('Enlace demasiado largo')
    registro = [0xD1, 0x01, len(carga), 0x55] + carga  # MB|ME|SR, tipo 'U'
    tlv = [0x03, len(registro)] + registro + [0xFE]
    while len(tlv) % 4:
        tlv.append(0x00)
    return tlv


def grabar(con, url: str):
    cc = leer_paginas(con, 3)[:4]  # capability container
    if cc[0] != 0xE1:
        raise IOError('El sticker no está formateado como NFC Forum (NTAG). Usa stickers NTAG213/215/216.')
    capacidad = cc[2] * 8
    datos = ndef_url(url)
    if len(datos) > capacidad:
        raise IOError(f'No cabe: el enlace ocupa {len(datos)} bytes y el sticker tiene {capacidad}.')
    if cc[3] != 0x00:
        raise IOError('El sticker está bloqueado contra escritura.')
    for i in range(0, len(datos), 4):
        escribir_pagina(con, 4 + i // 4, datos[i:i + 4])
    # verificación
    leido = []
    for p in range(4, 4 + (len(datos) + 15) // 16 * 4, 4):
        leido += leer_paginas(con, p)
    if leido[:len(datos)] != datos:
        raise IOError('La verificación no coincidió; vuelve a acercarlo.')


def teclear(texto: str):
    time.sleep(0.15)
    teclado.type(texto)
    teclado.press(Key.enter)
    teclado.release(Key.enter)


def enlace_en_portapapeles():
    try:
        t = (pyperclip.paste() or '').strip()
    except Exception:
        return None
    return t if DOMINIO in t and t.startswith('http') and len(t) < 200 else None


def main():
    print('=' * 62)
    print(' Estación NFC · Sistema de activos Grupo Firme')
    print(' Modo:', 'SOLO LEER' if SOLO_LEER else 'LEER y GRABAR (con el enlace copiado del ERP)')
    print(' Deja el cursor en el campo del ERP y acerca el sticker.  Ctrl+C = salir')
    print('=' * 62)
    ya_grabado = enlace_en_portapapeles()  # lo que ya estaba copiado al abrir no se graba
    ultimo_uid, avisado = None, False
    while True:
        lista = readers()
        if not lista:
            if not avisado:
                print('… Conecta el lector USB (esperando).')
                avisado = True
            time.sleep(1)
            continue
        if avisado:
            print('✓ Lector conectado:', lista[0])
            avisado = False
        con = lista[0].createConnection()
        try:
            con.connect()
        except (NoCardException, CardConnectionException):
            ultimo_uid = None
            time.sleep(0.25)
            continue
        try:
            uid = uid_de(con)
            if uid == ultimo_uid:  # sigue el mismo sticker sobre el lector
                time.sleep(0.3)
                continue
            ultimo_uid = uid
            url = None if SOLO_LEER else enlace_en_portapapeles()
            if url and url != ya_grabado:
                try:
                    grabar(con, url)
                    ya_grabado = url
                    print(f'✓ GRABADO y leído  {uid}  →  {url}')
                    teclear(uid + '#G')  # el ERP lo liga y lo marca como grabado
                    continue
                except Exception as e:
                    print(f'✗ No se pudo grabar {uid}: {e}')
            else:
                print(f'• Leído  {uid}')
            teclear(uid)
        except Exception as e:
            print('✗', e)
        finally:
            try:
                con.disconnect()
            except Exception:
                pass
        time.sleep(0.3)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('\nListo.')
