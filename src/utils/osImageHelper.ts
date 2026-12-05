/**
 * OS Image Helper - 根据字符串匹配返回操作系统图像路径与名称
 */

interface OSConfig {
  name: string
  image: string
  keywords: readonly string[]
}

const OS_NAME_SPLIT_REGEX = /[\s/]+/

const OS_CONFIGS: readonly OSConfig[] = [
  ['AlmaLinux', '/images/logo/os-alma.svg', ['alma', 'almalinux']],
  ['Alpine Linux', '/images/logo/os-alpine.webp', ['alpine', 'alpine linux']],
  ['Armbian', '/images/logo/os-armbian.svg', ['armbian']],
  ['CentOS', '/images/logo/os-centos.svg', ['centos', 'cent os']],
  ['Debian', '/images/logo/os-debian.svg', ['debian', 'deb']],
  ['FreeBSD', '/images/logo/os-freebsd.svg', ['freebsd', 'bsd']],
  ['Ubuntu', '/images/logo/os-ubuntu.svg', ['ubuntu', 'elementary']],
  ['Windows', '/images/logo/os-windows.svg', ['windows', 'win', 'microsoft', 'ms']],
  ['Arch Linux', '/images/logo/os-arch.svg', ['arch', 'archlinux', 'arch linux']],
  ['Kali Linux', '/images/logo/os-kail.svg', ['kail', 'kali', 'kali linux']],
  ['iStoreOS', '/images/logo/os-istore.png', ['istore', 'istoreos', 'istore os']],
  ['OpenWrt', '/images/logo/os-openwrt.svg', ['openwrt', 'open wrt', 'open-wrt', 'qwrt']],
  ['ImmortalWrt', '/images/logo/os-openwrt.svg', ['immortalwrt', 'immortal', 'emmortal']],
  ['NixOS', '/images/logo/os-nix.svg', ['nixos', 'nix os', 'nix']],
  ['Rocky Linux', '/images/logo/os-rocky.svg', ['rocky', 'rocky linux']],
  ['Fedora', '/images/logo/os-fedora.svg', ['fedora']],
  ['openSUSE', '/images/logo/os-openSUSE.svg', ['opensuse', 'suse']],
  ['Gentoo', '/images/logo/os-gentoo.svg', ['gentoo']],
  ['Red Hat', '/images/logo/os-redhat.svg', ['redhat', 'rhel', 'red hat']],
  ['Linux Mint', '/images/logo/os-mint.svg', ['mint', 'linux mint']],
  ['Manjaro', '/images/logo/os-manjaro-.svg', ['manjaro']],
  ['Synology DSM', '/images/logo/os-synology.ico', ['synology', 'dsm', 'synology dsm']],
  ['fnOS', '/images/logo/os-fnos.ico', ['fnos', 'fnnas']],
  ['Proxmox VE', '/images/logo/os-proxmox.ico', ['proxmox', 'proxmox ve']],
  ['macOS', '/images/logo/os-macos.svg', ['macos']],
  ['QTS', '/images/logo/os-qnap.svg', ['qts', 'quts hero', 'qes', 'qutscloud']],
  ['Astra Linux', '/images/logo/os-astar.png', ['astra', 'astra linux']],
  ['Orange Pi', '/images/logo/os-orange-pi.svg', ['orange pi', 'orangepi']],
  ['Huawei', '/images/logo/os-huawei.svg', ['huawei', 'euleros', 'euler os']],
  ['Aliyun', '/images/logo/alibabacloud-color.svg', ['aliyun', 'alibaba']],
  ['OpenCloudOS', '/images/logo/os-OpenCloudOS.png', ['opencloud']],
  ['Unraid', '/images/logo/os-unraid.svg', ['unraid']],
].map(([name, image, keywords]) => ({
  name: name as string,
  image: image as string,
  keywords: keywords as readonly string[],
}))

const DEFAULT_OS_CONFIG: OSConfig = {
  name: 'Unknown',
  image: '/images/logo/linux.svg',
  keywords: ['unknown'],
}

const osLookupCache = new Map<string, OSConfig>()

function matchOSConfig(normalized: string): OSConfig {
  for (const config of OS_CONFIGS) {
    for (const keyword of config.keywords) {
      if (normalized.includes(keyword))
        return config
    }
  }
  return DEFAULT_OS_CONFIG
}

function findOSConfig(osString: string): OSConfig {
  if (!osString)
    return DEFAULT_OS_CONFIG

  const cached = osLookupCache.get(osString)
  if (cached)
    return cached

  const matched = matchOSConfig(osString.toLowerCase().trim())
  if (osLookupCache.size < 256)
    osLookupCache.set(osString, matched)
  return matched
}

export function getOSImage(osString: string): string {
  return findOSConfig(osString).image
}

export function getOSName(osString: string): string {
  const config = findOSConfig(osString)
  if (config !== DEFAULT_OS_CONFIG)
    return config.name
  if (!osString)
    return 'Unknown'
  return osString.trim().split(OS_NAME_SPLIT_REGEX)[0] || 'Unknown'
}
