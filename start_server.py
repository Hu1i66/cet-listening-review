from pathlib import Path
import socket
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
PORT = 8765
TAILSCALE = Path('/Applications/Tailscale.app/Contents/MacOS/Tailscale')


def listening(host):
    with socket.socket() as connection:
        connection.settimeout(0.5)
        return connection.connect_ex((host, PORT)) == 0


def main():
    hosts = ['127.0.0.1']
    wifi = subprocess.run(['ipconfig', 'getifaddr', 'en0'], capture_output=True, text=True, timeout=5)
    if wifi.returncode == 0 and wifi.stdout.strip():
        hosts.append(wifi.stdout.strip())
    if TAILSCALE.exists():
        result = subprocess.run([str(TAILSCALE), 'ip', '-4'], capture_output=True, text=True, timeout=5)
        if result.returncode == 0 and result.stdout.strip():
            hosts.append(result.stdout.strip())
    work = ROOT / 'work'
    work.mkdir(exist_ok=True)
    with (work / 'server.log').open('a', encoding='utf-8') as log:
        for host in dict.fromkeys(hosts):
            if listening(host):
                print(f'端口已在使用：{host}:{PORT}')
                continue
            subprocess.Popen([sys.executable, str(ROOT / 'server.py'), '--host', host, '--port', str(PORT)],
                             cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
            print(f'启动服务：http://{host}:{PORT}/')


if __name__ == '__main__':
    main()
