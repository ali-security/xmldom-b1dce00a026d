'use strict'

const { DOMParser, XMLSerializer, DOMImplementation } = require('../../lib')

// Characterization of the parse/DOM attribute de-duplication behaviour that the
// O(M^2)->O(M) index refactor must preserve byte-for-byte (GHSA parse-dedup).
// release-0.8.x has no NamedNodeMap unit coverage, so this suite is written from
// scratch: it asserts current behaviour and stays green across the refactor.
describe('NamedNodeMap de-duplication behaviour (characterization)', () => {
	const doc = new DOMImplementation().createDocument(null, 'root')
	const serialize = (el) => new XMLSerializer().serializeToString(el)

	it('getNamedItem returns undefined when no attribute matches', () => {
		const el = doc.createElement('e')
		el.setAttribute('x', '1')
		expect(el.attributes.getNamedItem('nope')).toBeUndefined()
	})

	it('getNamedItem returns the attribute matching by nodeName', () => {
		const el = doc.createElement('e')
		el.setAttribute('x', '1')
		expect(el.attributes.getNamedItem('x')).toBe(el.attributes.item(0))
	})

	it('a duplicate nodeName keeps the first position and takes the last value', () => {
		const el = doc.createElement('e')
		const x1 = doc.createAttribute('x')
		x1.value = '1'
		el.setAttributeNode(x1)
		const y = doc.createAttribute('y')
		y.value = '9'
		el.setAttributeNode(y)
		const x2 = doc.createAttribute('x')
		x2.value = '2'
		const returned = el.setAttributeNode(x2)

		expect(returned).toBe(x1) // the replaced attribute is returned
		expect(el.attributes.length).toBe(2)
		// last value wins, first occurrence's position kept (x before y)
		expect(serialize(el)).toStrictEqual('<e x="2" y="9"/>')
	})

	it('setting the same attribute instance twice does not duplicate it', () => {
		const el = doc.createElement('e')
		const x = doc.createAttribute('x')
		x.value = '1'
		el.setAttributeNode(x)
		el.setAttributeNode(x)
		expect(el.attributes.length).toBe(1)
	})

	it('duplicate qualified names in different namespaces are kept distinct', () => {
		const el = doc.createElement('e2')
		const p = doc.createAttributeNS('P', 'p:x')
		p.value = '1'
		el.setAttributeNode(p)
		const q = doc.createAttributeNS('Q', 'q:x')
		q.value = '2'
		el.setAttributeNode(q)

		expect(el.attributes.length).toBe(2)
		expect(serialize(el)).toStrictEqual(
			'<e2 xmlns:p="P" p:x="1" xmlns:q="Q" q:x="2"/>'
		)
	})

	it('many distinct attributes parse and serialize in source order', () => {
		const names = Array.from({ length: 50 }, (_, i) => 'a' + i)
		const source = '<r ' + names.map((n) => n + '="x"').join(' ') + '/>'
		const el = new DOMParser().parseFromString(
			source,
			'text/xml'
		).documentElement

		expect(el.attributes.length).toBe(names.length)
		expect(serialize(el)).toStrictEqual(source)
	})
})

// The O(1) membership index must stay in sync with the ordered list across
// removals and namespace-aware replacements, and must treat Object.prototype
// member names as ordinary attribute names (GHSA-8344-3jmq-59r6).
describe('NamedNodeMap membership index consistency', () => {
	const doc = new DOMImplementation().createDocument(null, 'root')
	const serialize = (el) => new XMLSerializer().serializeToString(el)

	it('a removed attribute can be set again without duplicating it', () => {
		const el = doc.createElement('e')
		el.setAttribute('x', '1')
		el.removeAttribute('x')
		expect(el.attributes.length).toBe(0)
		el.setAttribute('x', '2')
		el.setAttribute('x', '3')
		expect(el.attributes.length).toBe(1)
		expect(el.getAttribute('x')).toBe('3')
	})

	it('a setNamedItemNS replacement with a different nodeName re-keys the index', () => {
		const el = doc.createElement('e')
		const p = doc.createAttributeNS('N', 'p:x')
		p.value = '1'
		el.setAttributeNodeNS(p)
		const q = doc.createAttributeNS('N', 'q:x')
		q.value = '2'
		expect(el.setAttributeNodeNS(q)).toBe(p)
		expect(el.attributes.length).toBe(1)

		// q:x is now the indexed name and is replaced in place
		el.setAttribute('q:x', '3')
		expect(el.attributes.length).toBe(1)
		expect(el.getAttribute('q:x')).toBe('3')
		// p:x left the map, so setting it appends a new attribute
		el.setAttribute('p:x', '4')
		expect(el.attributes.length).toBe(2)
		expect(el.getAttribute('p:x')).toBe('4')
	})

	it('attributes named like Object.prototype members are ordinary keys', () => {
		const el = doc.createElement('e')
		el.setAttribute('__proto__', '1')
		el.setAttribute('__proto__', '2')
		el.setAttribute('constructor', 'a')
		el.setAttribute('hasOwnProperty', 'b')
		expect(el.attributes.length).toBe(3)
		expect(el.getAttribute('__proto__')).toBe('2')
		expect(el.getAttribute('constructor')).toBe('a')
		expect(el.getAttribute('hasOwnProperty')).toBe('b')
	})

	it('parses attributes named like Object.prototype members', () => {
		const source = '<r constructor="1" toString="2" valueOf="3"/>'
		const el = new DOMParser().parseFromString(
			source,
			'text/xml'
		).documentElement
		expect(el.attributes.length).toBe(3)
		expect(serialize(el)).toStrictEqual(source)
	})
})
