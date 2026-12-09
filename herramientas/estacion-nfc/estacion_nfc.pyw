"""
Estación NFC · Sistema de activos Grupo Firme (Departamento de TICS)
Autor: Oscar Cota Latorre

Programa con ventana para el lector/grabador USB (tipo ACR122U) y el ERP en el navegador:
  • LEER: al acercar un sticker escribe su número en el campo donde esté el cursor + Enter.
  • GRABAR: si copiaste el enlace de un activo en el ERP (Etiquetas NFC → "1 · Enlace" → Copiar),
    el siguiente sticker se graba con ese enlace y se liga (manda "número#G" + Enter).
  • DIAGNÓSTICO: revisa el servicio de tarjetas inteligentes de Windows y el driver del lector.
"""
import os
import queue
import subprocess
import sys
import threading
import time
import webbrowser
import tkinter as tk
from tkinter import ttk, messagebox

FALTA = None
try:
    from smartcard.System import readers
    from smartcard.Exceptions import NoCardException, CardConnectionException
    import pyperclip
    from pynput.keyboard import Controller, Key
except ImportError as e:  # se avisa en la ventana
    FALTA = str(e)

APP = 'Estación NFC · Grupo Firme'
ERP_NFC = 'https://activos.gfmexico.mx/#/etiquetas-nfc'
DRIVER_ACS = 'https://www.acs.com.hk/en/driver/3/acr122u-usb-nfc-reader/'
DOMINIO = 'activos.gfmexico.mx/#/q/'
NAVY, TURQ, FONDO, TEXTO, GRIS = '#1A3D7C', '#00B5B8', '#F4F7FB', '#14213D', '#6B7A90'
SIN_VENTANA = 0x08000000 if os.name == 'nt' else 0
AQUI = os.path.dirname(os.path.abspath(__file__))


# ───────────────────────── NFC ─────────────────────────
def apdu(con, cmd):
    data, sw1, sw2 = con.transmit(cmd)
    if (sw1, sw2) != (0x90, 0x00):
        raise IOError(f'el lector respondió {sw1:02X}{sw2:02X}')
    return data


def uid_de(con):
    return ''.join(f'{b:02X}' for b in apdu(con, [0xFF, 0xCA, 0x00, 0x00, 0x00]))


def leer_paginas(con, pagina):
    return apdu(con, [0xFF, 0xB0, 0x00, pagina, 0x10])


def ndef_url(url):
    prefijo, resto = 0x00, url
    for codigo, p in ((0x04, 'https://'), (0x03, 'http://')):
        if url.startswith(p):
            prefijo, resto = codigo, url[len(p):]
            break
    carga = [prefijo] + list(resto.encode('utf-8'))
    registro = [0xD1, 0x01, len(carga), 0x55] + carga
    tlv = [0x03, len(registro)] + registro + [0xFE]
    while len(tlv) % 4:
        tlv.append(0x00)
    return tlv


def grabar(con, url):
    cc = leer_paginas(con, 3)[:4]
    if cc[0] != 0xE1:
        raise IOError('el sticker no es NTAG/NFC Forum (usa NTAG213/215/216)')
    datos = ndef_url(url)
    if len(datos) > cc[2] * 8:
        raise IOError(f'no cabe: ocupa {len(datos)} bytes y el sticker tiene {cc[2] * 8}')
    if cc[3] != 0x00:
        raise IOError('el sticker está bloqueado contra escritura')
    for i in range(0, len(datos), 4):
        apdu(con, [0xFF, 0xD6, 0x00, 4 + i // 4, 0x04] + datos[i:i + 4])
    leido = []
    for p in range(4, 4 + (len(datos) + 15) // 16 * 4, 4):
        leido += leer_paginas(con, p)
    if leido[:len(datos)] != datos:
        raise IOError('la verificación no coincidió; vuelve a acercarlo')


def enlace_copiado():
    try:
        t = (pyperclip.paste() or '').strip()
    except Exception:
        return None
    return t if DOMINIO in t and t.startswith('http') and len(t) < 200 else None


# ───────────────────────── Diagnóstico Windows ─────────────────────────
PS_DIAG = r"""
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$s=Get-Service SCardSvr -EA SilentlyContinue
if($s){"SERVICIO|$($s.Status)|$($s.StartType)"}else{"SERVICIO|NoExiste|"}
Get-PnpDevice -PresentOnly -EA SilentlyContinue | ?{
  $_.Class -match 'SmartCard' -or $_.InstanceId -match 'VID_072F' -or
  ($_.Status -ne 'OK' -and $_.InstanceId -match '^USB\\VID') -or
  ($_.Class -eq 'Keyboard' -and $_.InstanceId -match 'VID_')
} | %{ "DISP|$($_.Status)|$($_.Class)|$($_.FriendlyName)|$($_.InstanceId)" }
"""

PS_REPARAR = ("Set-Service SCardSvr -StartupType Automatic; Start-Service SCardSvr; "
              "Set-Service ScDeviceEnum -StartupType Manual -EA SilentlyContinue; "
              "Restart-Service ScDeviceEnum -EA SilentlyContinue")


def powershell(script):
    r = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
                       capture_output=True, text=True, encoding='utf-8', errors='replace',
                       creationflags=SIN_VENTANA, timeout=40)
    return r.stdout


def diagnosticar(hay_lector):
    """Regresa (lineas, sugerencia) en español."""
    if os.name != 'nt':
        return ['Diagnóstico disponible solo en Windows.'], None
    try:
        out = powershell(PS_DIAG)
    except Exception as e:
        return [f'No se pudo revisar Windows: {e}'], None
    lineas, sug = [], None
    serv, lectores, acs_mal, teclados = None, [], [], []
    for l in out.splitlines():
        p = l.strip().split('|')
        if p[0] == 'SERVICIO':
            serv = (p[1], p[2] if len(p) > 2 else '')
        elif p[0] == 'DISP' and len(p) >= 5:
            estado, clase, nombre, iid = p[1], p[2], p[3], p[4]
            if clase.lower().startswith('smartcard') and estado == 'OK':
                lectores.append(nombre)
            if 'VID_072F' in iid.upper() and estado != 'OK':
                acs_mal.append(f'{nombre or "Lector ACS"} ({estado})')
            elif estado != 'OK' and clase.lower() != 'keyboard':
                lineas.append(f'⚠ Dispositivo USB con problema: {nombre or iid} ({estado})')
            if clase == 'Keyboard':
                teclados.append(nombre)
    if serv:
        ok = serv[0] == 'Running'
        lineas.insert(0, ('✓' if ok else '✗') + f' Servicio "Tarjeta inteligente" de Windows: '
                      f'{"funcionando" if ok else serv[0]} (inicio: {serv[1] or "?"})')
    if lectores:
        lineas.append('✓ Windows ve el lector: ' + ', '.join(lectores))
    else:
        lineas.append('✗ Windows no tiene ningún lector de tarjetas (PC/SC) instalado.')
    for a in acs_mal:
        lineas.append(f'✗ El lector ACS está conectado pero sin driver: {a}')
    if len(teclados) > 1:
        lineas.append(f'• Teclados USB detectados: {len(teclados)} (si tu lector es "tipo teclado", es uno de ellos)')

    if acs_mal:
        sug = 'driver'
    elif lectores and not hay_lector:
        sug = 'servicio'
    elif serv and serv[0] != 'Running':
        sug = 'servicio'
    elif not lectores:
        sug = 'teclado_o_driver'
    return lineas, sug


# ───────────────────────── Ventana ─────────────────────────
class App:
    def __init__(self, root):
        self.root = root
        self.q = queue.Queue()
        self.solo_leer = tk.BooleanVar(value=False)
        self.lector = None
        self.ya_grabado = None
        self.diag_hecho = False
        self.inicio = time.time()

        root.title(APP)
        root.geometry('640x620')
        root.minsize(520, 520)
        root.configure(bg=FONDO)
        try:
            root.iconbitmap(os.path.join(AQUI, 'estacion_nfc.ico'))
        except Exception:
            pass

        cab = tk.Frame(root, bg=NAVY)
        cab.pack(fill='x')
        tk.Label(cab, text='Estación NFC', bg=NAVY, fg='white',
                 font=('Segoe UI Semibold', 18)).pack(anchor='w', padx=18, pady=(14, 0))
        tk.Label(cab, text='Sistema de activos · Grupo Firme · Departamento de TICS', bg=NAVY, fg='#BFD3F2',
                 font=('Segoe UI', 10)).pack(anchor='w', padx=18, pady=(0, 12))
        tk.Frame(root, bg=TURQ, height=4).pack(fill='x')

        cuerpo = tk.Frame(root, bg=FONDO)
        cuerpo.pack(fill='both', expand=True, padx=18, pady=14)

        est = tk.Frame(cuerpo, bg='white', highlightbackground='#D9E2EE', highlightthickness=1)
        est.pack(fill='x')
        self.punto = tk.Canvas(est, width=18, height=18, bg='white', highlightthickness=0)
        self.punto.pack(side='left', padx=(14, 8), pady=14)
        self.dot = self.punto.create_oval(2, 2, 16, 16, fill='#F2A93B', outline='')
        caja = tk.Frame(est, bg='white')
        caja.pack(side='left', fill='x', expand=True, pady=8)
        self.lbl_estado = tk.Label(caja, text='Buscando el lector USB…', bg='white', fg=TEXTO,
                                   font=('Segoe UI Semibold', 12), anchor='w')
        self.lbl_estado.pack(fill='x')
        self.lbl_enlace = tk.Label(caja, text='', bg='white', fg=GRIS, font=('Segoe UI', 9), anchor='w',
                                   justify='left', wraplength=440)
        self.lbl_enlace.pack(fill='x')

        modo = tk.Frame(cuerpo, bg=FONDO)
        modo.pack(fill='x', pady=(10, 4))
        tk.Label(modo, text='Modo:', bg=FONDO, fg=TEXTO, font=('Segoe UI', 10)).pack(side='left')
        tk.Radiobutton(modo, text='Leer y grabar', variable=self.solo_leer, value=False, bg=FONDO,
                       font=('Segoe UI', 10)).pack(side='left', padx=6)
        tk.Radiobutton(modo, text='Solo leer', variable=self.solo_leer, value=True, bg=FONDO,
                       font=('Segoe UI', 10)).pack(side='left')

        tk.Label(cuerpo, text='Deja el cursor en el campo del ERP (Escanear o Etiquetas NFC) y acerca el sticker.',
                 bg=FONDO, fg=GRIS, font=('Segoe UI', 9), anchor='w', wraplength=580,
                 justify='left').pack(fill='x')

        bots = tk.Frame(cuerpo, bg=FONDO)
        bots.pack(fill='x', pady=10)
        st = ttk.Style()
        st.configure('A.TButton', font=('Segoe UI', 9))
        for txt, fn in (('Abrir Etiquetas NFC', lambda: webbrowser.open(ERP_NFC)),
                        ('Diagnóstico', self.diagnostico),
                        ('Reparar servicio', self.reparar),
                        ('Driver del lector', lambda: webbrowser.open(DRIVER_ACS))):
            ttk.Button(bots, text=txt, style='A.TButton', command=fn).pack(side='left', padx=(0, 6))

        self.log = tk.Text(cuerpo, height=12, bg='white', fg=TEXTO, relief='flat', font=('Consolas', 10),
                           highlightbackground='#D9E2EE', highlightthickness=1, wrap='word')
        self.log.pack(fill='both', expand=True)
        self.log.tag_configure('ok', foreground='#0E8A5F')
        self.log.tag_configure('mal', foreground='#C0392B')
        self.log.tag_configure('info', foreground=NAVY)

        prueba = tk.Frame(cuerpo, bg=FONDO)
        prueba.pack(fill='x', pady=(10, 0))
        tk.Label(prueba, text='Prueba tipo teclado: haz clic aquí y acerca un sticker →', bg=FONDO, fg=GRIS,
                 font=('Segoe UI', 9)).pack(side='left')
        self.prueba = ttk.Entry(prueba, width=22)
        self.prueba.pack(side='left', padx=6, fill='x', expand=True)
        self.prueba.bind('<Return>', self.prueba_enter)

        self.escribir('Estación NFC lista. Conecta el lector y acerca un sticker.', 'info')
        if FALTA:
            self.escribir(f'✗ Faltan componentes ({FALTA}). Vuelve a ejecutar el instalador.', 'mal')
            self.estado('Faltan componentes: reinstala', '#C0392B')
        else:
            self.teclado = Controller()
            self.ya_grabado = enlace_copiado()
            threading.Thread(target=self.bucle, daemon=True).start()
        root.after(150, self.procesar)
        root.after(1000, self.revisar_enlace)

    # ── utilidades de interfaz
    def escribir(self, texto, tag=None):
        self.log.insert('end', time.strftime('%H:%M:%S  ') + texto + '\n', tag)
        self.log.see('end')

    def estado(self, texto, color):
        self.lbl_estado.config(text=texto)
        self.punto.itemconfig(self.dot, fill=color)

    def procesar(self):
        try:
            while True:
                tipo, dato = self.q.get_nowait()
                if tipo == 'log':
                    self.escribir(*dato)
                elif tipo == 'estado':
                    self.estado(*dato)
                elif tipo == 'diag':
                    self.mostrar_diag(*dato)
        except queue.Empty:
            pass
        if not FALTA and not self.lector and not self.diag_hecho and time.time() - self.inicio > 6:
            self.diag_hecho = True
            self.escribir('No aparece el lector. Revisando Windows…', 'info')
            self.diagnostico()
        self.root.after(150, self.procesar)

    def revisar_enlace(self):
        if not FALTA:
            url = None if self.solo_leer.get() else enlace_copiado()
            if url and url != self.ya_grabado:
                self.lbl_enlace.config(text='Siguiente sticker se GRABA con: ' + url, fg=TURQ)
            elif self.solo_leer.get():
                self.lbl_enlace.config(text='Solo lectura: los stickers no se modifican.', fg=GRIS)
            else:
                self.lbl_enlace.config(text='Para grabar: en Etiquetas NFC pulsa Copiar en "1 · Enlace".', fg=GRIS)
        self.root.after(1000, self.revisar_enlace)

    def prueba_enter(self, _e=None):
        t = self.prueba.get().strip()
        self.prueba.delete(0, 'end')
        if not t:
            return
        if self.lector:
            self.escribir(f'Prueba recibida: {t}', 'info')
        else:
            self.escribir(f'✓ Tu lector escribe como TECLADO (leyó {t}).', 'ok')
            self.escribir('  → Para LEER ya funciona directo en el ERP sin este programa: cursor en el campo y acerca el '
                          'sticker. Este tipo de lector NO puede grabar; para grabar se usa el celular o un lector PC/SC '
                          '(ACR122U).', 'info')

    # ── diagnóstico
    def diagnostico(self):
        self.escribir('Revisando servicio de tarjetas y drivers de Windows…', 'info')
        hay = bool(self.lector)
        threading.Thread(target=lambda: self.q.put(('diag', diagnosticar(hay))), daemon=True).start()

    def mostrar_diag(self, lineas, sug):
        for l in lineas:
            self.escribir(l, 'ok' if l.startswith('✓') else 'mal' if l.startswith('✗') else None)
        if sug == 'driver':
            self.escribir('→ Solución: pulsa "Driver del lector", descarga el "PC/SC Driver Installer", instálalo, '
                          'desconecta y vuelve a conectar el lector.', 'info')
        elif sug == 'servicio':
            self.escribir('→ Solución: pulsa "Reparar servicio" y acepta el aviso de Windows. Luego desconecta y '
                          'conecta el lector.', 'info')
        elif sug == 'teclado_o_driver':
            self.escribir('→ Dos posibilidades:\n'
                          '   1) Tu lector es "tipo teclado": haz clic en la caja de Prueba de abajo y acerca un sticker.'
                          ' Si aparece un número, ya sirve para LEER en el ERP.\n'
                          '   2) Le falta el driver: pulsa "Driver del lector", instala el "PC/SC Driver Installer",'
                          ' y desconecta/conecta el lector. Prueba otro puerto USB (de preferencia directo, sin hub).',
                          'info')
        elif os.name == 'nt' and lineas and not sug:
            self.escribir('✓ Todo en orden en Windows.', 'ok')

    def reparar(self):
        if os.name != 'nt':
            return
        cmd = ('Start-Process powershell -Verb RunAs -WindowStyle Hidden -ArgumentList '
               f"'-NoProfile -Command \"{PS_REPARAR}\"'")
        try:
            subprocess.Popen(['powershell', '-NoProfile', '-Command', cmd], creationflags=SIN_VENTANA)
            self.escribir('Se pidió permiso a Windows para encender el servicio de tarjetas. Acepta el aviso; '
                          'después desconecta y conecta el lector.', 'info')
        except Exception as e:
            self.escribir(f'✗ No se pudo: {e}', 'mal')

    # ── lector (hilo aparte)
    def teclear(self, texto):
        time.sleep(0.15)
        self.teclado.type(texto)
        self.teclado.press(Key.enter)
        self.teclado.release(Key.enter)

    def bucle(self):
        ultimo, error_prev = None, None
        while True:
            try:
                lista = readers()
            except Exception as e:
                lista = []
                if str(e) != error_prev:
                    error_prev = str(e)
                    self.q.put(('log', (f'✗ Windows no responde al lector: {e}', 'mal')))
            if not lista:
                if self.lector:
                    self.q.put(('log', ('Lector desconectado.', 'mal')))
                self.lector = None
                self.q.put(('estado', ('Lector no detectado — conecta el lector USB', '#F2A93B')))
                time.sleep(1)
                continue
            nombre = str(lista[0])
            if self.lector != nombre:
                self.lector = nombre
                self.q.put(('log', (f'✓ Lector conectado: {nombre}', 'ok')))
                self.q.put(('estado', (f'Lector listo · {nombre}', '#0E8A5F')))
            con = lista[0].createConnection()
            try:
                con.connect()
            except (NoCardException, CardConnectionException):
                ultimo = None
                time.sleep(0.25)
                continue
            except Exception:
                ultimo = None
                time.sleep(0.5)
                continue
            try:
                uid = uid_de(con)
                if uid == ultimo:
                    time.sleep(0.3)
                    continue
                ultimo = uid
                url = None if self.solo_leer.get() else enlace_copiado()
                if url and url != self.ya_grabado:
                    try:
                        grabar(con, url)
                        self.ya_grabado = url
                        self.q.put(('log', (f'✓ GRABADO y ligado {uid} → {url}', 'ok')))
                        self.teclear(uid + '#G')
                        continue
                    except Exception as e:
                        self.q.put(('log', (f'✗ No se pudo grabar {uid}: {e}', 'mal')))
                else:
                    self.q.put(('log', (f'• Leído {uid}', None)))
                self.teclear(uid)
            except Exception as e:
                self.q.put(('log', (f'✗ {e}', 'mal')))
            finally:
                try:
                    con.disconnect()
                except Exception:
                    pass
            time.sleep(0.3)


def main():
    root = tk.Tk()
    App(root)
    root.mainloop()


if __name__ == '__main__':
    main()
