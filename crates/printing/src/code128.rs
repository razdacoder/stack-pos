//! Code 128, code set B: letters, digits and signs as bars.

/// The widths of the bars and gaps of each symbol, bar first. The last one is the stop.
const SYMBOLS: [&str; 107] = [
    "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312",
    "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", "221231", "213212",
    "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321", "232121",
    "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331",
    "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123",
    "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224", "111422", "121124",
    "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114",
    "413111", "241112", "134111", "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
    "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311",
    "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];
const START_B: usize = 104;
const STOP: usize = 106;

/// The widths of the bars and gaps for this text, bar first. `None` when code set B can't hold it.
pub fn widths(text: &str) -> Option<Vec<usize>> {
    if text.is_empty() {
        return None;
    }
    let values: Vec<usize> = text
        .bytes()
        .map(|byte| (0x20..0x7f).contains(&byte).then(|| usize::from(byte - 0x20)))
        .collect::<Option<_>>()?;
    let sum: usize = values.iter().enumerate().map(|(at, value)| (at + 1) * value).sum();
    let check = (START_B + sum) % 103;
    let symbols = std::iter::once(START_B).chain(values).chain([check, STOP]);
    Some(
        symbols
            .flat_map(|symbol| SYMBOLS[symbol].bytes().map(|width| usize::from(width - b'0')))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_follows_the_rules_of_the_code() {
        for (at, symbol) in SYMBOLS[..STOP].iter().enumerate() {
            let widths: Vec<u8> = symbol.bytes().map(|width| width - b'0').collect();
            assert_eq!(widths.iter().sum::<u8>(), 11, "symbol {at} is eleven wide");
            assert_eq!(widths.iter().step_by(2).sum::<u8>() % 2, 0, "symbol {at} has even bars");
            assert_eq!(
                SYMBOLS.iter().filter(|other| *other == symbol).count(),
                1,
                "symbol {at} is there once"
            );
        }
    }

    #[test]
    fn the_known_example_has_its_check_symbol() {
        // "PJJ123C" with a check value of 54 in set A and 55 in set B, whose start is one higher.
        let widths = widths("PJJ123C").unwrap();
        let check: String = widths[8 * 6..9 * 6].iter().map(ToString::to_string).collect();
        assert_eq!(check, SYMBOLS[55]);
    }

    #[test]
    fn text_it_cannot_hold_is_refused() {
        assert_eq!((widths("Ṣ"), widths(""), widths("a\nb")), (None, None, None));
    }
}
