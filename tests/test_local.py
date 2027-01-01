"""Test detector using fake neighbor data; never send network requests."""
import importlib.util
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import patch
from ipaddress import IPv4Address, IPv4Network

spec=importlib.util.spec_from_file_location('detector',Path(__file__).resolve().parents[1]/'public/downloads/atdev-home-local.py')
detector=importlib.util.module_from_spec(spec)
spec.loader.exec_module(detector)

class DetectorTest(TestCase):
    def test_neighbor_filter(self):
        net=('wlan0',IPv4Address('192.168.1.20'),IPv4Address('192.168.1.1'),IPv4Network('192.168.1.0/24'))
        rows=[{'dst':'192.168.1.1','state':['REACHABLE'],'lladdr':'not-shared'},
              {'dst':'192.168.1.4','state':['STALE']},
              {'dst':'192.168.1.5','state':['FAILED']},
              {'dst':'8.8.8.8','state':['REACHABLE']}]
        with patch.object(detector,'local_network',return_value=net),patch.object(detector,'ip_json',return_value=rows):
            report=detector.report()
        self.assertEqual({d['ip'] for d in report['devices']},{'192.168.1.20','192.168.1.1','192.168.1.4'})
        self.assertNotIn('lladdr',str(report))
    def test_refresh_rejects_large_network(self):
        with patch.object(detector,'local_network',return_value=('eth0',IPv4Address('10.0.0.2'),IPv4Address('10.0.0.1'),IPv4Network('10.0.0.0/16'))):
            with self.assertRaises(ValueError):
                detector.report(True)
if __name__=='__main__':
    main()
